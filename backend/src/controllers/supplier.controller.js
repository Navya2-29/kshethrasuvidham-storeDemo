const db = require("../config/db.config");
const { getNextSequentialCode } = require("../utils/codeGenerator.util");

let schemaReadyPromise = null;

/**
 * Ensures:
 * 1) supplier_code allows NULL so soft-deleted rows can clear their code,
 * 2) already soft-deleted rows have supplier_code = NULL,
 * 3) unique indexes on suppliers only enforce uniqueness among active rows (is_active = 1).
 */
async function ensureSupplierSchema() {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      const [colInfo] = await db.query(
        `SELECT IS_NULLABLE, CHARACTER_MAXIMUM_LENGTH
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_NAME = 'suppliers' AND COLUMN_NAME = 'supplier_code'`
      );
      const isNullable = String(colInfo?.[0]?.IS_NULLABLE || "").toUpperCase() === "YES";
      const maxLen = Number(colInfo?.[0]?.CHARACTER_MAXIMUM_LENGTH) || 20;

      if (!isNullable) {
        const [idxRows] = await db.query(
          `SELECT i.is_unique_constraint
           FROM sys.indexes i
           WHERE i.object_id = OBJECT_ID('dbo.suppliers') AND i.name = 'uq_supplier_code'`
        );
        if (idxRows?.[0]) {
          if (idxRows[0].is_unique_constraint) {
            await db.query(`ALTER TABLE [dbo].[suppliers] DROP CONSTRAINT [uq_supplier_code]`);
          } else {
            await db.query(`DROP INDEX [uq_supplier_code] ON [dbo].[suppliers]`);
          }
        }
        await db.query(
          `ALTER TABLE [dbo].[suppliers] ALTER COLUMN [supplier_code] NVARCHAR(${maxLen}) NULL`
        );
        await db.query(
          `CREATE UNIQUE NONCLUSTERED INDEX [uq_supplier_code]
           ON [dbo].[suppliers] ([supplier_code])
           WHERE [supplier_code] IS NOT NULL AND [is_active] = 1`
        );
      }

      await db.query(
        `UPDATE [dbo].[suppliers]
         SET [supplier_code] = NULL
         WHERE [is_active] = 0 AND [supplier_code] IS NOT NULL`
      );

      const specs = [
        { name: "uq_supplier_code", col: "supplier_code" },
        { name: "uq_supplier_name", col: "supplier_name" },
        { name: "uq_mobile_number", col: "mobile_number" },
        { name: "uq_gst_number", col: "gst_number" },
      ];

      for (const spec of specs) {
        const [rows] = await db.query(
          `SELECT i.filter_definition, i.is_unique_constraint
           FROM sys.indexes i
           WHERE i.object_id = OBJECT_ID('dbo.suppliers') AND i.name = ?`,
          [spec.name]
        );
        const existing = rows?.[0];
        if (!existing) continue;

        const filter = String(existing.filter_definition || "").toLowerCase();
        if (filter.includes("is_active")) continue;

        if (existing.is_unique_constraint) {
          await db.query(`ALTER TABLE [dbo].[suppliers] DROP CONSTRAINT [${spec.name}]`);
        } else {
          await db.query(`DROP INDEX [${spec.name}] ON [dbo].[suppliers]`);
        }

        await db.query(
          `CREATE UNIQUE NONCLUSTERED INDEX [${spec.name}]
           ON [dbo].[suppliers] ([${spec.col}])
           WHERE [${spec.col}] IS NOT NULL AND [is_active] = 1`
        );
      }
    })().catch((err) => {
      schemaReadyPromise = null;
      console.warn("Could not update supplier schema/indexes:", err.message);
    });
  }
  return schemaReadyPromise;
}

async function isSupplierUsedInSalesOrPurchase(supplierId) {
  const [[row]] = await db.query(
    `SELECT CASE
       WHEN EXISTS (SELECT 1 FROM purchase_header WHERE supplier_id = ?)
         OR EXISTS (
           SELECT 1
           FROM sales_items si
           JOIN products p ON si.product_id = p.id
           WHERE p.supplier_id = ?
         )
       THEN 1 ELSE 0
     END AS is_locked`,
    [supplierId, supplierId]
  );
  return !!(row && row.is_locked);
}

// GET all suppliers
const getAllSuppliers = async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT 
        s.id,
        s.supplier_code,
        s.supplier_name,
        s.contact_person,
        s.mobile_number,
        s.office_number, 
        s.email,
        s.website,
        s.address,
        s.gst_number,
        CASE
          WHEN EXISTS (SELECT 1 FROM purchase_header ph WHERE ph.supplier_id = s.id)
            OR EXISTS (
              SELECT 1
              FROM sales_items si
              JOIN products p ON si.product_id = p.id
              WHERE p.supplier_id = s.id
            )
          THEN 1 ELSE 0
        END AS is_locked
      FROM suppliers s
      WHERE s.is_active = 1 
      ORDER BY s.id DESC
    `);

    res.json(  
      rows
    );

  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};
// GET next sequential supplier code (starts at 1)
const getNextSupplierCode = async (req, res) => {
  try {
    await ensureSupplierSchema();
    const next_code = await getNextSequentialCode(db, "suppliers", "supplier_code", { activeOnly: true });
    res.json({ next_code });
  } catch (err) {
    console.error("NEXT SUPPLIER CODE ERROR:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// CREATE new supplier
const createSupplier = async (req, res) => {
  console.log(req.body)
  try {
    await ensureSupplierSchema();

    const {
      supplier_code,
      supplier_name,
      contact_person,
      mobile_number,
      office_number,
      address,
      email,
      website,
      gst_number,
    } = req.body;

    let cleanCode = supplier_code !== undefined && supplier_code !== null ? String(supplier_code).trim() : "";
    const cleanName = supplier_name !== undefined && supplier_name !== null ? String(supplier_name).trim() : "";
    if (!cleanCode) {
      cleanCode = await getNextSequentialCode(db, "suppliers", "supplier_code", { activeOnly: true });
    }
    if (!cleanName) {
      return res.status(400).json({ message: "Supplier name is required" });
    }

    const [result] = await db.query(
      `INSERT INTO suppliers 
      (supplier_code, supplier_name, contact_person, mobile_number,
       office_number, address, email, website, gst_number, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        cleanCode,
        cleanName,
        contact_person || null,
        mobile_number || null,
        office_number || null,
        address || null,
        email || null,
        website || null,
        gst_number?.trim() || null,
      ]
    );

    res.status(201).json({
      message: "Supplier created successfully",
      id: result.insertId,
    });

  } catch (err) {
    console.error(err);

    if (err.code === "ER_DUP_ENTRY") {
      if (err.sqlMessage.includes("uq_supplier_code")) {
        return res.status(400).json({ message: "Supplier code already exists" });
      }
      if (err.sqlMessage.includes("uq_supplier_name")) {
        return res.status(400).json({ message: "Supplier name already exists" });
      }
      if (err.sqlMessage.includes("uq_mobile_number")) {
        return res.status(400).json({ message: "Mobile number already exists" });
      }
      if (err.sqlMessage.includes("uq_gst_number")) {
        return res.status(400).json({ message: "GST number already exists" });
      }
    }

    res.status(500).json({ message: "Internal server error" });
  }
};
// UPDATE supplier
const updateSupplier = async (req, res) => {
  try {
    await ensureSupplierSchema();
    const { id } = req.params;

    if (await isSupplierUsedInSalesOrPurchase(id)) {
      return res.status(400).json({
        message: "Cannot edit supplier because sales or purchase transactions exist for this supplier",
      });
    }

    const {
      supplier_code,
      supplier_name,
      contact_person,
      mobile_number,
      office_number,
      address,
      email,
      website,
      gst_number,
    } = req.body;

    const cleanCode = supplier_code !== undefined && supplier_code !== null ? String(supplier_code).trim() : "";
    const cleanName = supplier_name !== undefined && supplier_name !== null ? String(supplier_name).trim() : "";
    if (!cleanCode) {
      return res.status(400).json({ message: "Supplier code is required" });
    }
    if (!cleanName) {
      return res.status(400).json({ message: "Supplier name is required" });
    }

    await db.query(
      `UPDATE suppliers SET
        supplier_code=?,
        supplier_name=?,
        contact_person=?,
        mobile_number=?,
        office_number=?,
        address=?,
        email=?,
        website=?,
        gst_number=?
      WHERE id=?`,
      [
        cleanCode,
        cleanName,
        contact_person || null,
        mobile_number || null,
        office_number || null,
        address || null,
        email || null,
        website || null,
        gst_number?.trim() || null,
        id,
      ]
    );

    res.json({ message: "Supplier updated successfully" });

  } catch (err) {
    console.error(err);

    if (err.code === 'ER_DUP_ENTRY') {
      if (err.sqlMessage.includes('uq_supplier_code')) {
        return res.status(400).json({ message: 'Supplier code already exists' });
      }
      if (err.sqlMessage.includes('uq_supplier_name')) {
        return res.status(400).json({ message: 'Supplier name already exists' });
      }
      if (err.sqlMessage.includes('uq_mobile_number')) {
        return res.status(400).json({ message: 'Mobile number already exists' });
      }
      if (err.sqlMessage.includes('uq_gst_number')) {
        return res.status(400).json({ message: 'GST number already exists' });
      }
    }

    res.status(500).json({ message: 'Internal server error' });
  }
};

// DELETE supplier
const deleteSupplier = async (req, res) => {
  try {
    await ensureSupplierSchema();
    const { id } = req.params;

    if (await isSupplierUsedInSalesOrPurchase(id)) {
      return res.status(400).json({
        message: "Cannot delete supplier because sales or purchase transactions exist for this supplier",
      });
    }

    await db.query(
      "UPDATE suppliers SET is_active = 0, supplier_code = NULL WHERE id=?",
      [id]
    );

    res.json({ message: "Supplier deleted successfully" });

  } catch (err) {
    res.status(500).json({ message: "Server error" });
  }
};

module.exports = {
  getAllSuppliers,
  getNextSupplierCode,
  createSupplier,
  updateSupplier,
  deleteSupplier,
};
