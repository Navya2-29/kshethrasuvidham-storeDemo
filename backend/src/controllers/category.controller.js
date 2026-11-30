const db = require('../config/db.config');

// GET ALL
exports.getAllCategories = async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT id, category_code, category_name, category_nameml
      FROM categories
      WHERE is_active = 1
      ORDER BY id DESC
    `);

    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};

// CREATE
exports.createCategory = async (req, res) => {
  try {
    const { category_code, category_name, category_nameml } = req.body;

    if (!category_code || !category_name || !category_nameml) {
      return res.status(400).json({ message: 'Required fields missing' });
    }

    // Check if an ACTIVE category already exists with the same code or name
    const [activeCode] = await db.query(
      `SELECT id FROM categories WHERE category_code = ? AND is_active = 1`,
      [category_code]
    );
    if (activeCode.length > 0) {
      return res.status(400).json({ message: 'Category code already exists' });
    }

    const [activeName] = await db.query(
      `SELECT id FROM categories WHERE category_name = ? AND is_active = 1`,
      [category_name]
    );
    if (activeName.length > 0) {
      return res.status(400).json({ message: 'Category name already exists' });
    }

    // Check if an INACTIVE category exists with the same code or name
    const [inactiveRows] = await db.query(
      `SELECT id FROM categories WHERE (category_code = ? OR category_name = ?) AND is_active = 0`,
      [category_code, category_name]
    );

    if (inactiveRows.length > 0) {
      for (const row of inactiveRows) {
        const [prodCount] = await db.query(
          `SELECT COUNT(*) as count FROM products WHERE category_id = ?`,
          [row.id]
        );
        if (prodCount[0].count === 0) {
          await db.query(`DELETE FROM categories WHERE id = ?`, [row.id]);
        } else {
          // If referenced by products, reactivate and update this row
          await db.query(
            `UPDATE categories 
             SET category_code = ?, category_name = ?, category_nameml = ?, is_active = 1 
             WHERE id = ?`,
            [category_code, category_name, category_nameml, row.id]
          );
          return res.status(201).json({
            id: row.id,
            category_code,
            category_name,
            category_nameml,
          });
        }
      }
    }

    const [result] = await db.query(
      `INSERT INTO categories (category_code, category_name, category_nameml, is_active)
       VALUES (?, ?, ?, 1)`,
      [category_code, category_name, category_nameml]
    );

    res.status(201).json({
      id: result.insertId,
      category_code,
      category_name,
      category_nameml,
    });

  } catch (err) {
    console.error(err);

    if (err.code === 'ER_DUP_ENTRY') {
      if (err.sqlMessage.includes('uq_category_code')) {
        return res.status(400).json({ message: 'Category code already exists' });
      }
      if (err.sqlMessage.includes('uq_category_name')) {
        return res.status(400).json({ message: 'Category name already exists' });
      }
    }

    res.status(500).json({ message: 'Internal server error' });
  }
};

// UPDATE
exports.updateCategory = async (req, res) => {
  try {
    const { id } = req.params;
    const { category_code, category_name, category_nameml } = req.body;

    if (!category_code || !category_name || !category_nameml) {
      return res.status(400).json({ message: 'Required fields missing' });
    }

    // Check if another active category has the same code or name
    const [activeCode] = await db.query(
      `SELECT id FROM categories WHERE category_code = ? AND id != ? AND is_active = 1`,
      [category_code, id]
    );
    if (activeCode.length > 0) {
      return res.status(400).json({ message: 'Category code already exists' });
    }

    const [activeName] = await db.query(
      `SELECT id FROM categories WHERE category_name = ? AND id != ? AND is_active = 1`,
      [category_name, id]
    );
    if (activeName.length > 0) {
      return res.status(400).json({ message: 'Category name already exists' });
    }

    // If an inactive unreferenced category has this code or name, clean it up
    const [inactiveRows] = await db.query(
      `SELECT id FROM categories WHERE (category_code = ? OR category_name = ?) AND id != ? AND is_active = 0`,
      [category_code, category_name, id]
    );
    for (const row of inactiveRows) {
      const [prodCount] = await db.query(
        `SELECT COUNT(*) as count FROM products WHERE category_id = ?`,
        [row.id]
      );
      if (prodCount[0].count === 0) {
        await db.query(`DELETE FROM categories WHERE id = ?`, [row.id]);
      }
    }

    await db.query(
      `UPDATE categories
       SET category_code=?, category_name=?, category_nameml=?
       WHERE id=?`,
      [category_code, category_name, category_nameml, id]
    );

    res.json({ message: 'Category updated successfully' });

  } catch (err) {
    console.error(err);
    if (err.code === 'ER_DUP_ENTRY') {
      if (err.sqlMessage.includes('uq_category_code')) {
        return res.status(400).json({ message: 'Category code already exists' });
      }
      if (err.sqlMessage.includes('uq_category_name')) {
        return res.status(400).json({ message: 'Category name already exists' });
      }
    }
    res.status(500).json({ message: 'Internal server error' });
  }
};

// DELETE
exports.deleteCategory = async (req, res) => {
  try {
    const { id } = req.params;

    // Check if category is used by any products
    const [products] = await db.query(
      "SELECT COUNT(*) as count FROM products WHERE category_id = ?",
      [id]
    );

    if (products[0].count > 0) {
      // If products exist, soft-delete to protect product history
      await db.query("UPDATE categories SET is_active = 0 WHERE id=?", [id]);
      return res.json({ message: 'Category deactivated because products are linked to it' });
    }

    // If no products use this category, hard delete so code and name can be reused immediately
    await db.query("DELETE FROM categories WHERE id=?", [id]);

    res.json({ message: 'Category deleted successfully' });

  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};
