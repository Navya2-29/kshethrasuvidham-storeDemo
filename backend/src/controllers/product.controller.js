const db = require("../config/db.config");
const { getSoleDepartmentId } = require("../utils/stockSync.util");

let ensureProductMrpColumnsPromise = null;

function ensureProductMrpColumns() {
  if (!ensureProductMrpColumnsPromise) {
    ensureProductMrpColumnsPromise = (async () => {
      const [cols] = await db.query(
        `SELECT COLUMN_NAME AS [Field] FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'products' AND COLUMN_NAME = 'is_price_editable'`
      );
      if (!cols || cols.length === 0) {
        await db.query(`ALTER TABLE [products] ADD [is_price_editable] BIT NOT NULL DEFAULT 0`);
        console.log("Added column is_price_editable to products table");
      }

      const [supCols] = await db.query(
        `SELECT COLUMN_NAME AS [Field] FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'products' AND COLUMN_NAME = 'supplier_id'`
      );
      if (!supCols || supCols.length === 0) {
        await db.query(`ALTER TABLE [products] ADD [supplier_id] INT NULL`);
        console.log("Added column supplier_id to products table");
      }

      const [slMrpCols] = await db.query(
        `SELECT COLUMN_NAME AS [Field] FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'products' AND COLUMN_NAME = 'SL_MRP'`
      );
      if (!slMrpCols || slMrpCols.length === 0) {
        await db.query(`ALTER TABLE [products] ADD [SL_MRP] DECIMAL(18,2) NULL`);
        console.log("Added column SL_MRP to products table");
      }

      const [mlCols] = await db.query(
        `SELECT IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'products' AND COLUMN_NAME = 'product_nameml'`
      );
      if (mlCols?.[0]?.IS_NULLABLE === 'NO') {
        await db.query(
          `IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'uq_product_nameml' AND object_id = OBJECT_ID('products'))
             DROP INDEX [uq_product_nameml] ON [products];
           ALTER TABLE [products] ALTER COLUMN [product_nameml] NVARCHAR(200) NULL;
           CREATE UNIQUE NONCLUSTERED INDEX [uq_product_nameml] ON [products]([product_nameml])
             WHERE [product_nameml] IS NOT NULL AND [product_nameml] <> '';`
        );
        console.log("Updated product_nameml to nullable and filtered uq_product_nameml index");
      }
    })().catch((err) => {
      ensureProductMrpColumnsPromise = null;
      console.error("Failed ensuring product columns:", err.message);
    });
  }
  return ensureProductMrpColumnsPromise;
}

ensureProductMrpColumns();

async function isBookstore() {
  const [[row]] = await db.query(
    "SELECT is_bookstore FROM client_settings WHERE id = 1"
  );
  return !!(row && row.is_bookstore);
}

function toIdArray(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
}

// Validates and normalizes the product payload. Returns { errors, values }.
function validateProductInput(body, bookstore) {
  const errors = [];

  const product_name = (body.product_name || "").trim();
  const product_nameml = (body.product_nameml || "").trim() || null;
  const unit = (body.unit || "").trim();
  const sale_item = (body.sale_item || "").trim();
  const category = Number(body.category);
  const supplier_id = body.supplier_id ? Number(body.supplier_id) : null;

  const cost_price = Number(body.cost_price);
  const rawRlMrp =
    body.mrp !== undefined && body.mrp !== ""
      ? body.mrp
      : body.retail_mrp;
  const rawSlMrp =
    body.SL_MRP !== undefined && body.SL_MRP !== ""
      ? body.SL_MRP
      : body.special_mrp;
  const mrp = Number(rawRlMrp);
  const SL_MRP =
    rawSlMrp === undefined || rawSlMrp === null || rawSlMrp === ""
      ? 0
      : Number(rawSlMrp);
  const selling_price = Number(body.selling_price);

  const gst_percent =
    body.gst_percent === undefined || body.gst_percent === ""
      ? 0
      : Number(body.gst_percent);
  const min_qty =
    body.min_qty === undefined || body.min_qty === "" ? 0 : Number(body.min_qty);
  const max_qty =
    body.max_qty === undefined || body.max_qty === "" ? 0 : Number(body.max_qty);

  const is_price_editable =
    body.is_price_editable === 1 ||
    body.is_price_editable === true ||
    body.is_price_editable === "1" ||
    body.is_price_editable === "Y"
      ? 1
      : 0;

  const author_ids = toIdArray(body.author_ids);
  const publisher_ids = toIdArray(body.publisher_ids);

  if (!product_name) errors.push("Product name is required");
  if (!unit) errors.push("Unit is required");
  if (!category) errors.push("Category is required");
  if (!sale_item) errors.push("Sale item is required");

  if (body.cost_price === undefined || body.cost_price === "" || isNaN(cost_price)) {
    errors.push("Cost amount is required and must be a number");
  }
  if (isNaN(SL_MRP) || SL_MRP < 0) {
    errors.push("Special MRP (SL MRP) must be a valid non-negative number");
  }
  if (rawRlMrp === undefined || rawRlMrp === "" || isNaN(mrp)) {
    errors.push("Retail MRP (RL MRP) is required and must be a number");
  }
  if (body.selling_price === undefined || body.selling_price === "" || isNaN(selling_price)) {
    errors.push("Selling price is required and must be a number");
  }

  if (isNaN(gst_percent) || gst_percent < 0 || gst_percent > 100) {
    errors.push("GST % must be a number between 0 and 100");
  }
  if (isNaN(min_qty) || min_qty < 0) {
    errors.push("Minimum quantity must be a non-negative number");
  }
  if (isNaN(max_qty) || max_qty < 0) {
    errors.push("Maximum quantity must be a non-negative number");
  }
  if (max_qty > 0 && min_qty > max_qty) {
    errors.push("Minimum quantity cannot be greater than maximum quantity");
  }

  if (!isNaN(cost_price) && !isNaN(mrp) && !isNaN(selling_price)) {
    if (!(cost_price <= selling_price && selling_price <= mrp && cost_price <= mrp)) {
      errors.push("Prices must satisfy Cost Price <= Selling Price <= Retail MRP (RL MRP)");
    }
  }

  if (bookstore) {
    if (!author_ids.length) errors.push("At least one author is required for Book Store products");
    if (!publisher_ids.length) errors.push("At least one publisher is required for Book Store products");
  }

  return {
    errors,
    values: {
      product_name,
      product_nameml,
      unit,
      category,
      supplier_id,
      sale_item,
      is_price_editable,
      cost_price,
      mrp,
      SL_MRP,
      selling_price,
      gst_percent,
      min_qty,
      max_qty,
      author_ids,
      publisher_ids,
      hsn_code: (body.hsn_code || "").trim() || null,
    },
  };
}

function mapDupEntryError(err) {
  if (err.code !== "ER_DUP_ENTRY") return null;
  const msg = err.sqlMessage || err.message || "";
  if (msg.includes("product_code")) return "Product code already exists";
  // Check the more specific key name first - "uq_product_nameml" contains
  // "uq_product_name" as a substring, so order matters here.
  if (msg.includes("uq_product_nameml")) return "Regional name already exists";
  if (msg.includes("uq_product_name")) return "Product name already exists";
  if (msg.includes("uq_hsn_code")) return "HSN code already exists";
  if (msg.includes("uq_product_full")) {
    return "Same product already exists for this category, author and publisher";
  }
  return "Duplicate value";
}

// Shared: fetch products (optionally including inactive) with their
// authors/publishers batched in, to avoid N+1 queries.
async function fetchProducts({ activeOnly }) {
  await ensureProductMrpColumns();
  // In single-department stores, every MAIN_STORE stock change is mirrored
  // into that sole department (see stockSync.util.js) but never reduced by
  // sales - so MAIN_STORE alone would show a stale, ever-growing number.
  // The department's row is the one sales actually keep accurate there.
  const soleDeptId = await getSoleDepartmentId(db);
  const stockLocationType = soleDeptId ? "DEPARTMENT" : "MAIN_STORE";
  const stockLocationId = soleDeptId ? soleDeptId : 0;

  const [rows] = await db.query(
    `
      SELECT p.id,
       p.product_code,
       p.product_name,
       COALESCE(p.product_nameml, '') AS product_nameml,
       p.unit,
       c.category_name AS category,
       c.id AS cid,
       p.supplier_id,
       COALESCE(NULLIF(sup.supplier_name, ''), 'Default Supplier') AS supplier_name,
       a.author_name,
       a.id AS author_id,
       pub.publisher_name,
       pub.id AS publisher_id,
       p.min_qty,
       p.max_qty,
       p.cost_price,
       p.mrp,
       COALESCE(p.SL_MRP, 0) AS SL_MRP,
       p.selling_price,
       p.gst_percent,
       p.sale_item,
       COALESCE(p.is_price_editable, 0) AS is_price_editable,
       p.hsn_code,
       p.is_active,
       p.created_by,
       u.username AS created_by_name,
       p.created_at,
       p.updated_at,
       COALESCE(s.qty, 0) + COALESCE(s.free_qty, 0) - COALESCE(s.damaged_qty, 0) AS current_stock,
       CASE
         WHEN EXISTS (SELECT 1 FROM purchase_items pi WHERE pi.product_id = p.id)
           OR EXISTS (SELECT 1 FROM sales_items si WHERE si.product_id = p.id)
         THEN 1 ELSE 0
       END AS is_locked
FROM products p
JOIN categories c ON p.category_id = c.id
LEFT JOIN suppliers sup ON p.supplier_id = sup.id
LEFT JOIN authors a ON p.author_id = a.id
LEFT JOIN publishers pub ON p.publisher_id = pub.id
LEFT JOIN users u ON p.created_by = u.id
LEFT JOIN stock s ON s.product_id = p.id AND s.location_type = ? AND s.location_id = ?
${activeOnly ? "WHERE p.is_active = 1" : ""}
ORDER BY p.product_code ASC
`,
    [stockLocationType, stockLocationId]
  );

  const ids = rows.map((r) => r.id);
  const authorsByProduct = {};
  const publishersByProduct = {};

  if (ids.length) {
    const [authorRows] = await db.query(
      `SELECT pa.product_id, a.id, a.author_name
       FROM product_authors pa
       JOIN authors a ON a.id = pa.author_id
       WHERE pa.product_id IN (?)`,
      [ids]
    );
    authorRows.forEach((r) => {
      (authorsByProduct[r.product_id] ??= []).push({ id: r.id, author_name: r.author_name });
    });

    const [publisherRows] = await db.query(
      `SELECT pp.product_id, p.id, p.publisher_name
       FROM product_publishers pp
       JOIN publishers p ON p.id = pp.publisher_id
       WHERE pp.product_id IN (?)`,
      [ids]
    );
    publisherRows.forEach((r) => {
      (publishersByProduct[r.product_id] ??= []).push({ id: r.id, publisher_name: r.publisher_name });
    });
  }

  return rows.map((r) => ({
    ...r,
    authors: authorsByProduct[r.id] || [],
    publishers: publishersByProduct[r.id] || [],
  }));
}

// GET all products (active only - used by the Product Master screen)
exports.getAllProducts = async (req, res) => {
  try {
    const result = await fetchProducts({ activeOnly: true });
    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
};

// GET full product report (active + inactive, full details) - used by the
// PDF/Excel bulk export.
exports.getProductsReport = async (req, res) => {
  try {
    const result = await fetchProducts({ activeOnly: false });
    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
};

async function isProductUsedInSalesOrPurchase(connOrDb, productId) {
  const [[row]] = await connOrDb.query(
    `SELECT CASE
       WHEN EXISTS (SELECT 1 FROM purchase_items WHERE product_id = ?)
         OR EXISTS (SELECT 1 FROM sales_items WHERE product_id = ?)
       THEN 1 ELSE 0
     END AS is_locked`,
    [productId, productId]
  );
  return !!(row && row.is_locked);
}

// Check if a product has any transaction records preventing hard deletion
async function isProductReferenced(connOrDb, productId) {
  const tables = [
    'sales_items',
    'purchase_items',
    'direct_entry',
    'opening_stock',
    'order_items',
    'stock_transfer',
    'damage_records',
    'stock_ledger'
  ];
  for (const table of tables) {
    try {
      const [[{ count }]] = await connOrDb.query(
        `SELECT COUNT(*) as count FROM ${table} WHERE product_id = ?`,
        [productId]
      );
      if (count > 0) return true;
    } catch (e) {
      // Table might not exist or be empty
    }
  }

  try {
    const [[stockRow]] = await connOrDb.query(
      `SELECT COALESCE(SUM(qty + free_qty + damaged_qty), 0) as total_qty FROM stock WHERE product_id = ?`,
      [productId]
    );
    if (stockRow && stockRow.total_qty > 0) return true;
  } catch (e) {}

  return false;
}

// Free up unique constraints held by an inactive product
async function freeInactiveProduct(connOrDb, productId) {
  const referenced = await isProductReferenced(connOrDb, productId);
  if (!referenced) {
    await connOrDb.query("DELETE FROM product_authors WHERE product_id = ?", [productId]);
    await connOrDb.query("DELETE FROM product_publishers WHERE product_id = ?", [productId]);
    await connOrDb.query("DELETE FROM stock WHERE product_id = ?", [productId]);
    await connOrDb.query("DELETE FROM products WHERE id = ?", [productId]);
  } else {
    await connOrDb.query(
      `UPDATE products 
       SET product_code = CONCAT(product_code, '_del_', id),
           product_name = CONCAT(product_name, ' (deleted-', id, ')'),
           product_nameml = CASE WHEN product_nameml IS NOT NULL AND product_nameml <> '' THEN CONCAT(product_nameml, ' (deleted-', id, ')') ELSE NULL END
       WHERE id = ?`,
      [productId]
    );
  }
}

const { getNextSequentialCode } = require("../utils/codeGenerator.util");

// GET next sequential product code (starts at 1)
exports.getNextProductCode = async (req, res) => {
  try {
    const next_code = await getNextSequentialCode(db, "products", "product_code", { activeOnly: false });
    res.json({ next_code });
  } catch (err) {
    console.error("NEXT PRODUCT CODE ERROR:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// CREATE product
exports.createProduct = async (req, res) => {
  try {
    await ensureProductMrpColumns();
    const bookstore = await isBookstore();
    let product_code = (req.body.product_code || "").trim();
    if (!product_code) {
      product_code = await getNextSequentialCode(db, "products", "product_code", { activeOnly: false });
    }
    const { errors, values } = validateProductInput(req.body, bookstore);

    if (errors.length) {
      return res.status(400).json({ message: errors.join(" | "), errors });
    }

    const conn = await db.getConnection();

    try {
      await conn.beginTransaction();

      // Check for active duplicates
      const [activeCode] = await conn.query(
        "SELECT id FROM products WHERE product_code = ? AND is_active = 1",
        [product_code]
      );
      if (activeCode.length > 0) {
        await conn.rollback();
        return res.status(400).json({ message: "Product code already exists" });
      }

      const [activeName] = await conn.query(
        "SELECT id FROM products WHERE product_name = ? AND is_active = 1",
        [values.product_name]
      );
      if (activeName.length > 0) {
        await conn.rollback();
        return res.status(400).json({ message: "Product name already exists" });
      }

      // If an inactive product holds this code or name, free it up
      const [inactiveRows] = await conn.query(
        "SELECT id FROM products WHERE (product_code = ? OR product_name = ?) AND is_active = 0",
        [product_code, values.product_name]
      );
      for (const row of inactiveRows) {
        await freeInactiveProduct(conn, row.id);
      }

      const primaryAuthorId = values.author_ids[0] || null;
      const primaryPublisherId = values.publisher_ids[0] || null;

      const [result] = await conn.query(
        `INSERT INTO products (
          product_code, product_name, product_nameml, unit, category_id, supplier_id,
          author_id, publisher_id, min_qty, max_qty, cost_price, selling_price,
          mrp, SL_MRP, gst_percent, sale_item, is_price_editable, hsn_code, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          product_code,
          values.product_name,
          values.product_nameml,
          values.unit,
          values.category,
          values.supplier_id,
          primaryAuthorId,
          primaryPublisherId,
          values.min_qty,
          values.max_qty,
          values.cost_price,
          values.selling_price,
          values.mrp,
          values.SL_MRP,
          values.gst_percent,
          values.sale_item,
          values.is_price_editable,
          values.hsn_code,
          req.user?.id || null,
        ]
      );

      const productId = result.insertId;

      for (const authorId of values.author_ids) {
        await conn.query(
          "INSERT INTO product_authors (product_id, author_id) VALUES (?, ?)",
          [productId, authorId]
        );
      }
      for (const publisherId of values.publisher_ids) {
        await conn.query(
          "INSERT INTO product_publishers (product_id, publisher_id) VALUES (?, ?)",
          [productId, publisherId]
        );
      }

      await conn.commit();

      return res.status(201).json({
        id: productId,
        message: "Product created successfully",
      });
    } catch (err) {
      await conn.rollback();
      console.error("CREATE PRODUCT ERROR:", err);

      const dupMessage = mapDupEntryError(err);
      if (dupMessage) return res.status(400).json({ message: dupMessage });

      return res.status(500).json({ message: "Server error" });
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error("CREATE PRODUCT ERROR:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// UPDATE product
exports.updateProduct = async (req, res) => {
  try {
    await ensureProductMrpColumns();
    const { id } = req.params;

    const bookstore = await isBookstore();
    const { errors, values } = validateProductInput(req.body, bookstore);

    if (errors.length) {
      return res.status(400).json({ message: errors.join(" | "), errors });
    }

    const conn = await db.getConnection();

    try {
      await conn.beginTransaction();

      if (await isProductUsedInSalesOrPurchase(conn, id)) {
        await conn.rollback();
        return res.status(400).json({
          message: "Cannot edit product because sales or purchase transactions exist for this product",
        });
      }

      const primaryAuthorId = values.author_ids[0] || null;
      const primaryPublisherId = values.publisher_ids[0] || null;

      const [result] = await conn.query(
        `UPDATE products SET
          product_name=?,
          product_nameml=?,
          unit=?,
          category_id=?,
          supplier_id=?,
          author_id=?,
          publisher_id=?,
          min_qty=?,
          max_qty=?,
          cost_price=?,
          selling_price=?,
          mrp=?,
          SL_MRP=?,
          gst_percent=?,
          sale_item=?,
          is_price_editable=?,
          hsn_code=?
        WHERE id=? AND is_active=1`,
        [
          values.product_name,
          values.product_nameml,
          values.unit,
          values.category,
          values.supplier_id,
          primaryAuthorId,
          primaryPublisherId,
          values.min_qty,
          values.max_qty,
          values.cost_price,
          values.selling_price,
          values.mrp,
          values.SL_MRP,
          values.gst_percent,
          values.sale_item,
          values.is_price_editable,
          values.hsn_code,
          id,
        ]
      );

      if (result.affectedRows === 0) {
        await conn.rollback();
        return res.status(404).json({ message: "Product not found" });
      }

      await conn.query("DELETE FROM product_authors WHERE product_id=?", [id]);
      await conn.query("DELETE FROM product_publishers WHERE product_id=?", [id]);

      for (const authorId of values.author_ids) {
        await conn.query(
          "INSERT INTO product_authors (product_id, author_id) VALUES (?, ?)",
          [id, authorId]
        );
      }
      for (const publisherId of values.publisher_ids) {
        await conn.query(
          "INSERT INTO product_publishers (product_id, publisher_id) VALUES (?, ?)",
          [id, publisherId]
        );
      }

      await conn.commit();

      return res.json({ message: "Product updated successfully" });
    } catch (err) {
      await conn.rollback();
      console.error("UPDATE PRODUCT ERROR:", err);

      const dupMessage = mapDupEntryError(err);
      if (dupMessage) return res.status(400).json({ message: dupMessage });

      return res.status(500).json({ message: "Server error" });
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error("UPDATE PRODUCT ERROR:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// DELETE product
exports.deleteProduct = async (req, res) => {
  const conn = await db.getConnection();
  try {
    const { id } = req.params;
    await conn.beginTransaction();

    const [[product]] = await conn.query(
      "SELECT id, product_code, product_name FROM products WHERE id = ? AND is_active = 1",
      [id]
    );

    if (!product) {
      await conn.rollback();
      return res.status(404).json({ message: "Product not found" });
    }

    if (await isProductUsedInSalesOrPurchase(conn, id)) {
      await conn.rollback();
      return res.status(400).json({
        message: "Cannot delete product because sales or purchase transactions exist for this product",
      });
    }

    const referenced = await isProductReferenced(conn, id);

    if (!referenced) {
      // Hard delete if never used in transactions
      await conn.query("DELETE FROM product_authors WHERE product_id = ?", [id]);
      await conn.query("DELETE FROM product_publishers WHERE product_id = ?", [id]);
      await conn.query("DELETE FROM stock WHERE product_id = ?", [id]);
      await conn.query("DELETE FROM products WHERE id = ?", [id]);
    } else {
      // Soft delete & suffix unique fields so the product code can be reused
      await conn.query(
        `UPDATE products 
         SET is_active = 0,
             product_code = CONCAT(product_code, '_del_', id),
             product_name = CONCAT(product_name, ' (deleted-', id, ')'),
             product_nameml = CASE WHEN product_nameml IS NOT NULL AND product_nameml <> '' THEN CONCAT(product_nameml, ' (deleted-', id, ')') ELSE NULL END
         WHERE id = ?`,
        [id]
      );
    }

    await conn.commit();
    res.json({ message: "Product deleted successfully" });
  } catch (err) {
    await conn.rollback();
    console.error("DELETE PRODUCT ERROR:", err);
    res.status(500).json({ message: "Server error" });
  } finally {
    conn.release();
  }
};

exports.productByCode = async (req, res) => {
  try {
    await ensureProductMrpColumns();
    const { code } = req.params;

    const [rows] = await db.query(
      `SELECT
         p.id,
         p.product_code,
         p.product_name,
         p.unit,
         p.category_id,
         c.category_name,
         p.min_qty,
         p.max_qty,
         p.cost_price,
         p.selling_price,
         p.mrp,
         COALESCE(p.SL_MRP, 0) AS SL_MRP
       FROM products p
       LEFT JOIN categories c ON p.category_id = c.id
       WHERE p.product_code = ?
       AND p.is_active = 1`,
      [code],
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "Product not found" });
    }

    res.json(rows[0]); // full product details including category_name
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
};
