const db = require('../config/db.config');
const { getNextSequentialCode } = require('../utils/codeGenerator.util');

let schemaReadyPromise = null;

async function ensureCategorySchema() {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      const [cols] = await db.query(
        `SELECT IS_NULLABLE, CHARACTER_MAXIMUM_LENGTH
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_NAME = 'categories' AND COLUMN_NAME = 'category_nameml'`
      );
      const isNullable = String(cols?.[0]?.IS_NULLABLE || '').toUpperCase() === 'YES';
      const maxLen = Number(cols?.[0]?.CHARACTER_MAXIMUM_LENGTH) || 150;
      if (!isNullable) {
        const [idxRows] = await db.query(
          `SELECT i.is_unique_constraint
           FROM sys.indexes i
           WHERE i.object_id = OBJECT_ID('dbo.categories') AND i.name = 'uq_category_nameml'`
        );
        if (idxRows?.[0]) {
          if (idxRows[0].is_unique_constraint) {
            await db.query(`ALTER TABLE [dbo].[categories] DROP CONSTRAINT [uq_category_nameml]`);
          } else {
            await db.query(`DROP INDEX [uq_category_nameml] ON [dbo].[categories]`);
          }
        }
        await db.query(
          `ALTER TABLE [dbo].[categories] ALTER COLUMN [category_nameml] NVARCHAR(${maxLen}) NULL`
        );
        await db.query(
          `CREATE UNIQUE NONCLUSTERED INDEX [uq_category_nameml]
           ON [dbo].[categories] ([category_nameml])
           WHERE [category_nameml] IS NOT NULL AND [is_active] = 1`
        );
      }
    })().catch((err) => {
      schemaReadyPromise = null;
      console.warn('Could not alter categories.category_nameml:', err.message);
    });
  }
  return schemaReadyPromise;
}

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

// NEXT CODE (starts at 1)
exports.getNextCategoryCode = async (req, res) => {
  try {
    await ensureCategorySchema();
    const next_code = await getNextSequentialCode(db, 'categories', 'category_code', { activeOnly: false });
    res.json({ next_code });
  } catch (err) {
    console.error('NEXT CATEGORY CODE ERROR:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// CREATE
exports.createCategory = async (req, res) => {
  try {
    await ensureCategorySchema();
    const { category_code, category_name, category_nameml } = req.body;
    let cleanCode = category_code !== undefined && category_code !== null ? String(category_code).trim() : '';
    const cleanName = category_name !== undefined && category_name !== null ? String(category_name).trim() : '';
    const cleanNameMl = category_nameml !== undefined && category_nameml !== null && String(category_nameml).trim() !== ''
      ? String(category_nameml).trim()
      : null;

    if (!cleanCode) {
      cleanCode = await getNextSequentialCode(db, 'categories', 'category_code', { activeOnly: false });
    }

    if (!cleanName) {
      return res.status(400).json({ message: 'Required fields missing' });
    }

    // Check if an ACTIVE category already exists with the same code or name
    const [activeCode] = await db.query(
      `SELECT id FROM categories WHERE category_code = ? AND is_active = 1`,
      [cleanCode]
    );
    if (activeCode.length > 0) {
      return res.status(400).json({ message: 'Category code already exists' });
    }

    const [activeName] = await db.query(
      `SELECT id FROM categories WHERE category_name = ? AND is_active = 1`,
      [cleanName]
    );
    if (activeName.length > 0) {
      return res.status(400).json({ message: 'Category name already exists' });
    }

    // Check if an INACTIVE category exists with the same code or name
    const [inactiveRows] = await db.query(
      `SELECT id FROM categories WHERE (category_code = ? OR category_name = ?) AND is_active = 0`,
      [cleanCode, cleanName]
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
            [cleanCode, cleanName, cleanNameMl, row.id]
          );
          return res.status(201).json({
            id: row.id,
            category_code: cleanCode,
            category_name: cleanName,
            category_nameml: cleanNameMl,
          });
        }
      }
    }

    const [result] = await db.query(
      `INSERT INTO categories (category_code, category_name, category_nameml, is_active)
       VALUES (?, ?, ?, 1)`,
      [cleanCode, cleanName, cleanNameMl]
    );

    res.status(201).json({
      id: result.insertId,
      category_code: cleanCode,
      category_name: cleanName,
      category_nameml: cleanNameMl,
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
    await ensureCategorySchema();
    const { id } = req.params;
    const { category_code, category_name, category_nameml } = req.body;
    const cleanCode = category_code !== undefined && category_code !== null ? String(category_code).trim() : '';
    const cleanName = category_name !== undefined && category_name !== null ? String(category_name).trim() : '';
    const cleanNameMl = category_nameml !== undefined && category_nameml !== null && String(category_nameml).trim() !== ''
      ? String(category_nameml).trim()
      : null;

    if (!cleanCode || !cleanName) {
      return res.status(400).json({ message: 'Required fields missing' });
    }

    // Check if another active category has the same code or name
    const [activeCode] = await db.query(
      `SELECT id FROM categories WHERE category_code = ? AND id != ? AND is_active = 1`,
      [cleanCode, id]
    );
    if (activeCode.length > 0) {
      return res.status(400).json({ message: 'Category code already exists' });
    }

    const [activeName] = await db.query(
      `SELECT id FROM categories WHERE category_name = ? AND id != ? AND is_active = 1`,
      [cleanName, id]
    );
    if (activeName.length > 0) {
      return res.status(400).json({ message: 'Category name already exists' });
    }

    // If an inactive unreferenced category has this code or name, clean it up
    const [inactiveRows] = await db.query(
      `SELECT id FROM categories WHERE (category_code = ? OR category_name = ?) AND id != ? AND is_active = 0`,
      [cleanCode, cleanName, id]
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
      [cleanCode, cleanName, cleanNameMl, id]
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
