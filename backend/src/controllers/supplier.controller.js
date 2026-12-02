const db = require("../config/db.config");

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
// CREATE new supplier
const createSupplier = async (req, res) => {
  console.log(req.body)
  try {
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

    const [result] = await db.query(
      `INSERT INTO suppliers 
      (supplier_code, supplier_name, contact_person, mobile_number,
       office_number, address, email, website, gst_number, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        supplier_code,
        supplier_name,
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
        supplier_code,
        supplier_name,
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
    const { id } = req.params;

    if (await isSupplierUsedInSalesOrPurchase(id)) {
      return res.status(400).json({
        message: "Cannot delete supplier because sales or purchase transactions exist for this supplier",
      });
    }

    await db.query(
      "UPDATE suppliers SET is_active = 0 WHERE id=?",
      [id]
    );

    res.json({ message: "Supplier deleted successfully" });

  } catch (err) {
    res.status(500).json({ message: "Server error" });
  }
};

module.exports = {
  getAllSuppliers,
  createSupplier,
  updateSupplier,
  deleteSupplier,
};
