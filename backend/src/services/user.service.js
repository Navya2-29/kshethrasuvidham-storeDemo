const db = require("../config/db.config");
const permissions = require("../config/role-permissions");
const {
  hashPassword
} = require("../utils/password.util");

async function getRoleName(roleId) {
  const [rows] = await db.query(
    "SELECT role_name FROM roles WHERE id = ?",
    [roleId]
  );

  return rows.length
    ? rows[0].role_name
    : null;
}

function canManage(loggedRole, targetRole) {
  return permissions[loggedRole]
    ?.includes(targetRole);
}

async function ensureSingleSuperAdmin(targetRole, excludeUserId = null) {
  if (String(targetRole || "").toUpperCase() !== "SUPER_ADMIN") {
    return;
  }

  let sql = `
    SELECT TOP 1 u.id
    FROM users u
    INNER JOIN roles r ON r.id = u.role_id
    WHERE UPPER(r.role_name) = 'SUPER_ADMIN'
      AND u.is_active = 1
  `;
  const params = [];
  if (excludeUserId !== null && excludeUserId !== undefined) {
    sql += " AND u.id != ?";
    params.push(excludeUserId);
  }

  const [rows] = await db.query(sql, params);
  if (rows.length > 0) {
    const err = new Error(
      "Only one Super Admin is allowed. Delete the existing Super Admin before creating another."
    );
    err.statusCode = 400;
    throw err;
  }
}

// Check if a user has created any records in audit logs
async function isUserReferenced(connOrDb, userId) {
  const tables = [
    'sales_header',
    'purchase_header',
    'products',
    'direct_entry',
    'damage_records',
    'stock_transfer',
    'opening_stock',
    'stock_ledger'
  ];
  for (const table of tables) {
    try {
      const [[{ count }]] = await connOrDb.query(
        `SELECT COUNT(*) as count FROM ${table} WHERE created_by = ?`,
        [userId]
      );
      if (count > 0) return true;
    } catch (e) {}
  }
  return false;
}

// Free up unique constraints held by an inactive user
async function freeInactiveUser(connOrDb, userId) {
  const referenced = await isUserReferenced(connOrDb, userId);
  if (!referenced) {
    await connOrDb.query("DELETE FROM users WHERE id = ?", [userId]);
  } else {
    await connOrDb.query(
      `UPDATE users 
       SET username = CONCAT(username, '_del_', id),
           email = CASE WHEN email IS NOT NULL THEN CONCAT(id, '_del_', email) ELSE NULL END,
           mobile_number = CASE WHEN mobile_number IS NOT NULL THEN CONCAT(id, '_del_', mobile_number) ELSE NULL END
       WHERE id = ?`,
      [userId]
    );
  }
}

// Validate basic required fields
function validateUserInput(data, isCreate = true) {
  if (isCreate) {
    const username = (data.username || "").trim();
    if (!username) {
      const err = new Error("Username is required");
      err.statusCode = 400;
      throw err;
    }
  }

  if (!data.role_id) {
    const err = new Error("Role is required");
    err.statusCode = 400;
    throw err;
  }
}

exports.getAllUsers = async (loggedUser) => {

  const allowedRoles =
    permissions[loggedUser.role] || [];

  if (!allowedRoles.length) {
    return [];
  }

  const placeholders =
    allowedRoles.map(() => '?').join(',');

  const [rows] = await db.query(`
   SELECT
      u.id,
      u.username,
      u.password,
      u.email,
      u.mobile_number,
      u.is_active,
      u.role_id,
      r.role_name,
      u.last_login_at,
      u.created_at,
      u.updated_at
    FROM users u
    INNER JOIN roles r
      ON r.id = u.role_id
    WHERE u.is_active = 1
      AND r.role_name IN (?)
    ORDER BY u.id DESC
  `, [allowedRoles]);


  return rows;
};

exports.getUserById = async (
  loggedUser,
  id
) => {

  const [rows] = await db.query(`
    SELECT
      u.id,
      u.username,
      u.password,
      u.email,
      u.mobile_number,
      u.role_id,
      r.role_name,
      u.is_active
    FROM users u
    INNER JOIN roles r
      ON r.id = u.role_id
    WHERE u.id = ?
  `, [id]);

  if (!rows.length) {
    throw new Error("User not found");
  }

  const user = rows[0];

  if (
    !canManage(
      loggedUser.role,
      user.role_name
    )
  ) {
    throw new Error("No permission");
  }

  return user;
};

exports.createUser = async (
  loggedUser,
  data
) => {
  validateUserInput(data, true);

  const targetRole =
    await getRoleName(data.role_id);

  if (
    !canManage(
      loggedUser.role,
      targetRole
    )
  ) {
    const err = new Error(
      "No permission to create this role"
    );
    err.statusCode = 403;
    throw err;
  }

  await ensureSingleSuperAdmin(targetRole);

  const username = data.username.trim();
  const email = data.email.trim();
  const mobile = data.mobile_number.toString().trim();

  // Check active duplicates
  const [activeUser] = await db.query(
    "SELECT id FROM users WHERE username = ? AND is_active = 1",
    [username]
  );
  if (activeUser.length > 0) {
    const err = new Error("Username already exists");
    err.statusCode = 400;
    throw err;
  }

  const [activeEmail] = await db.query(
    "SELECT id FROM users WHERE email = ? AND is_active = 1",
    [email]
  );
  if (activeEmail.length > 0) {
    const err = new Error("Email already exists");
    err.statusCode = 400;
    throw err;
  }

  const [activeMobile] = await db.query(
    "SELECT id FROM users WHERE mobile_number = ? AND is_active = 1",
    [mobile]
  );
  if (activeMobile.length > 0) {
    const err = new Error("Mobile number already exists");
    err.statusCode = 400;
    throw err;
  }

  // Free any inactive users holding username, email, or mobile
  const [inactiveRows] = await db.query(
    "SELECT id FROM users WHERE (username = ? OR email = ? OR mobile_number = ?) AND is_active = 0",
    [username, email, mobile]
  );
  for (const row of inactiveRows) {
    await freeInactiveUser(db, row.id);
  }

  const [insertRes] = await db.query(`
    INSERT INTO users
    (
      username,
      password,
      email,
      mobile_number,
      role_id,
      created_by
    )
    VALUES (?,?,?,?,?,?)
  `, [
    username,
    data.password,
    email,
    mobile,
    data.role_id,
    loggedUser.id
  ]);

  return { id: insertRes.insertId, role_name: targetRole };
};

exports.updateUser = async (loggedUser, userId, data) => {

  const existing = await exports.getUserById(loggedUser, userId);

  if (!existing) {
    const err = new Error("User not found");
    err.statusCode = 404;
    throw err;
  }

  if (!canManage(loggedUser.role, existing.role_name)) {
    const err = new Error("No permission to update user");
    err.statusCode = 403;
    throw err;
  }

  validateUserInput(data, false);

  const newRole = await getRoleName(data.role_id);

  if (!canManage(loggedUser.role, newRole)) {
    const err = new Error("No permission to assign role");
    err.statusCode = 403;
    throw err;
  }

  await ensureSingleSuperAdmin(newRole, userId);

  const email = data.email.trim();
  const mobile = data.mobile_number.toString().trim();

  // Check active duplicates excluding this user
  const [activeEmail] = await db.query(
    "SELECT id FROM users WHERE email = ? AND id != ? AND is_active = 1",
    [email, userId]
  );
  if (activeEmail.length > 0) {
    const err = new Error("Email already exists");
    err.statusCode = 400;
    throw err;
  }

  const [activeMobile] = await db.query(
    "SELECT id FROM users WHERE mobile_number = ? AND id != ? AND is_active = 1",
    [mobile, userId]
  );
  if (activeMobile.length > 0) {
    const err = new Error("Mobile number already exists");
    err.statusCode = 400;
    throw err;
  }

  // Free any inactive user holding this email or mobile
  const [inactiveRows] = await db.query(
    "SELECT id FROM users WHERE (email = ? OR mobile_number = ?) AND id != ? AND is_active = 0",
    [email, mobile, userId]
  );
  for (const row of inactiveRows) {
    await freeInactiveUser(db, row.id);
  }

  if (!data.password || data.password === "") {
    delete data.password;
  }

  const fields = [
    "email = ?",
    "mobile_number = ?",
    "role_id = ?",
    "updated_by = ?"
  ];

  const values = [
    email,
    mobile,
    data.role_id,
    loggedUser.id
  ];

  if (data.password && data.password.trim()) {
    const isSuperOrAdmin = loggedUser.role === 'SUPER_ADMIN' || loggedUser.role === 'ADMIN';
    if (!isSuperOrAdmin) {
      const err = new Error("Only Admin and Super Admin can change passwords");
      err.statusCode = 403;
      throw err;
    }
    fields.push("password = ?");
    values.push(data.password.trim());
  }

  values.push(userId);

  await db.query(`
    UPDATE users
    SET ${fields.join(", ")}
    WHERE id = ?
  `, values);

  return {
    message: "User updated successfully"
  };
};

exports.deleteUser = async (loggedUser, userId) => {

  const existing = await exports.getUserById(loggedUser, userId);

  if (!existing) {
    const err = new Error("User not found");
    err.statusCode = 404;
    throw err;
  }

  const referenced = await isUserReferenced(db, userId);

  if (!referenced) {
    await db.query("DELETE FROM users WHERE id = ?", [userId]);
  } else {
    await db.query(`
      UPDATE users
      SET is_active = 0,
          username = CONCAT(username, '_del_', id),
          email = CONCAT(id, '_del_', email),
          mobile_number = CONCAT(id, '_del_', mobile_number),
          updated_by = ?
      WHERE id = ?
    `, [
      loggedUser.id,
      userId
    ]);
  }

  return true;
};

// ============================================
// CHANGE PASSWORD
// ============================================
exports.changePassword = async (
  loggedUser,
  userId,
  password
) => {

  // ----------------------------
  // VALIDATION
  // ----------------------------
  if (!userId) {
    throw new Error("User id required");
  }

  if (!password || password.trim() === "") {
    throw new Error("Password required");
  }

  if (password.length < 6) {
    throw new Error(
      "Password must be minimum 6 characters"
    );
  }

  // ----------------------------
  // GET TARGET USER
  // ----------------------------
  const [rows] = await db.query(`
    SELECT
      u.id,
      r.role_name
    FROM users u
    INNER JOIN roles r
      ON r.id = u.role_id
    WHERE u.id = ?
      AND u.is_active = 1
  `, [userId]);

  if (!rows.length) {
    throw new Error("User not found");
  }

  const targetUser = rows[0];

  // ----------------------------
  // PERMISSION CHECK
  // Only Admin and Super Admin can change passwords
  // ----------------------------
  const isSuperOrAdmin =
    loggedUser.role === 'SUPER_ADMIN' || loggedUser.role === 'ADMIN';

  if (!isSuperOrAdmin) {
    const err = new Error("Only Admin and Super Admin can change passwords");
    err.statusCode = 403;
    throw err;
  }

  // ----------------------------
  // UPDATE
  // ----------------------------
  await db.query(`
    UPDATE users
    SET
      password = ?,
      updated_by = ?,
      updated_at = NOW()
    WHERE id = ?
  `, [
    password.trim(),
    loggedUser.id,
    userId
  ]);

  // ----------------------------
  // RESPONSE
  // ----------------------------
  return {
    user_id: Number(userId)
  };
};