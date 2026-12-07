const db = require('../config/db.config');
const { getNextSequentialCode } = require('./codeGenerator.util');

let ensureDeptInFlight = null;

/**
 * Ensures at least one active department exists (creates "Main Store" when
 * 0 active departments exist, e.g. on a freshly cleared database) and copies
 * any existing MAIN_STORE stock into it so Sales works immediately.
 */
async function createDefaultDepartmentIfNone(conn) {
  const [activeDepts] = await conn.query(
    'SELECT id FROM departments WHERE is_active = 1'
  );
  if (activeDepts.length > 0) {
    return activeDepts;
  }

  const [existingRows] = await conn.query(
    'SELECT dept_name, dept_nameml FROM departments'
  );
  const usedNames = new Set(
    (existingRows || []).map((r) => String(r.dept_name || '').trim().toLowerCase())
  );
  const usedNamesMl = new Set(
    (existingRows || []).map((r) => String(r.dept_nameml || '').trim().toLowerCase())
  );

  let suffix = 0;
  let deptName = 'Main Store';
  while (usedNames.has(deptName.toLowerCase()) || usedNamesMl.has(deptName.toLowerCase())) {
    suffix += 1;
    deptName = `Main Store ${suffix}`;
  }

  const nextCode = await getNextSequentialCode(conn, 'departments', 'dept_code', {
    activeOnly: false,
  });

  const [insertRes] = await conn.query(
    `INSERT INTO departments (dept_code, dept_name, dept_nameml, is_active)
     VALUES (?, ?, ?, 1)`,
    [nextCode, deptName, deptName]
  );

  const newDeptId = insertRes.insertId;

  if (newDeptId) {
    await conn.query(
      `INSERT INTO stock (product_id, location_type, location_id, qty, free_qty, damaged_qty)
       SELECT ms.product_id, 'DEPARTMENT', ?, ms.qty, COALESCE(ms.free_qty, 0), COALESCE(ms.damaged_qty, 0)
       FROM stock ms
       WHERE ms.location_type = 'MAIN_STORE'
         AND ms.location_id = 0
         AND NOT EXISTS (
           SELECT 1 FROM stock ds
           WHERE ds.product_id = ms.product_id
             AND ds.location_type = 'DEPARTMENT'
             AND ds.location_id = ?
         )`,
      [newDeptId, newDeptId]
    );
  }

  console.log(`Auto-created default active department "${deptName}" (id=${newDeptId})`);
  return [{ id: newDeptId }];
}

async function ensureDefaultDepartment(conn) {
  if (conn && conn !== db) {
    return createDefaultDepartmentIfNone(conn);
  }

  if (!ensureDeptInFlight) {
    ensureDeptInFlight = createDefaultDepartmentIfNone(db).finally(() => {
      ensureDeptInFlight = null;
    });
  }
  return ensureDeptInFlight;
}

/**
 * Single-store auto-mirror.
 *
 * Some temples run a godown + several departments (Purchase/Opening/Direct
 * Entry land in the godown, Stock Transfer moves it to a department, Sales
 * sells from the department). Other temples have just one store - for them
 * the godown/department split is pure friction, since Sales can never sell
 * from the godown directly.
 *
 * Rather than changing how Purchase/Opening/Direct Entry write stock (risky -
 * that logic is already correct and well-tested for the multi-department
 * case), this mirrors every godown (MAIN_STORE) stock change into the sole
 * department's stock automatically, within the same transaction, whenever
 * exactly one active department exists. When 0 active departments exist, a
 * default active department ("Main Store") is automatically created first.
 */

async function getSoleDepartmentId(conn) {
  const depts = await ensureDefaultDepartment(conn || db);
  return depts.length === 1 ? depts[0].id : null;
}

/**
 * Mirrors a MAIN_STORE stock delta into the sole department's stock.
 * qty/free_qty may be negative (used for reversals/cancellations).
 */
async function mirrorToSoleDepartment(conn, product_id, qty, free_qty = 0) {
  const deptId = await getSoleDepartmentId(conn);
  if (!deptId) return;

  const [existing] = await conn.query(
    `SELECT id, qty, free_qty FROM stock WHERE product_id = ? AND location_type = 'DEPARTMENT' AND location_id = ?`,
    [product_id, deptId]
  );

  const deltaQty = Number(qty) || 0;
  const deltaFree = Number(free_qty) || 0;

  if (existing.length > 0) {
    const newQty = Math.max(0, Number(existing[0].qty || 0) + deltaQty);
    const newFree = Math.max(0, Number(existing[0].free_qty || 0) + deltaFree);
    await conn.query(
      `UPDATE stock SET qty = ?, free_qty = ? WHERE id = ?`,
      [newQty, newFree, existing[0].id]
    );
  } else {
    const initQty = Math.max(0, deltaQty);
    const initFree = Math.max(0, deltaFree);
    await conn.query(
      `INSERT INTO stock (product_id, location_type, location_id, qty, free_qty) VALUES (?, 'DEPARTMENT', ?, ?, ?)`,
      [product_id, deptId, initQty, initFree]
    );
  }
}

ensureDefaultDepartment(db).catch((err) => {
  console.warn('Could not verify default department on startup:', err.message);
});

module.exports = { getSoleDepartmentId, mirrorToSoleDepartment, ensureDefaultDepartment };
