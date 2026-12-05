const db = require('../config/db.config');
const { getSoleDepartmentId } = require('../utils/stockSync.util');

function getPeriodCondition(period, dateExpr) {
  if (period === 'today') {
    return ` AND ${dateExpr} = CAST(GETDATE() AS DATE)`;
  }
  return ` AND ${dateExpr} >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)
           AND ${dateExpr} <= CAST(GETDATE() AS DATE)`;
}

exports.getDashboard = async (req, res) => {
  try {
    const rawPeriod = String(req.query?.period || 'month').toLowerCase();
    const period = rawPeriod === 'today' ? 'today' : 'month';

    const salesPeriodSql = getPeriodCondition(period, 'CAST(receipt_date AS DATE)');
    const salesAliasPeriodSql = getPeriodCondition(period, 'CAST(sh.receipt_date AS DATE)');
    const purchPeriodSql = getPeriodCondition(period, 'CAST(COALESCE(receipt_date, invoice_date) AS DATE)');

    const [[sales]] = await db.query(`
      SELECT
        COALESCE(SUM(COALESCE(bill_amount, total_amount, 0)), 0) AS totalSales,
        COALESCE(SUM(COALESCE(discount_amount, 0)), 0) AS totalDiscount,
        COUNT(*) AS totalOrders
      FROM sales_header
      WHERE status = 'ACTIVE'
      ${salesPeriodSql}
    `);

    const [[purchase]] = await db.query(`
      SELECT
        COALESCE(SUM(COALESCE(bill_amount, total_amount, 0)), 0) AS totalPurchase,
        COUNT(*) AS totalPurchaseBills
      FROM purchase_header
      WHERE COALESCE(is_deleted, 0) = 0
        AND (status IS NULL OR status != 'CANCELLED')
      ${purchPeriodSql}
    `);

    const [[todaySales]] = await db.query(`
      SELECT COALESCE(SUM(COALESCE(bill_amount, total_amount, 0)), 0) AS total
      FROM sales_header
      WHERE CAST(receipt_date AS DATE) = CAST(GETDATE() AS DATE)
        AND status = 'ACTIVE'
    `);

    const [[todayPurchase]] = await db.query(`
      SELECT COALESCE(SUM(COALESCE(bill_amount, total_amount, 0)), 0) AS total
      FROM purchase_header
      WHERE CAST(COALESCE(receipt_date, invoice_date) AS DATE) = CAST(GETDATE() AS DATE)
        AND COALESCE(is_deleted, 0) = 0
        AND (status IS NULL OR status != 'CANCELLED')
    `);

    const [[products]] = await db.query(`
      SELECT COUNT(*) AS totalProducts
      FROM products
      WHERE is_active = 1
    `);

    const [[suppliers]] = await db.query(`
      SELECT COUNT(*) AS totalSuppliers
      FROM suppliers
      WHERE is_active = 1
    `);

    // Single-department stores mirror MAIN_STORE into the sole active department;
    // damage.controller already decrements stock.qty when recording damage, so
    // available stock is SUM(qty + free_qty) without subtracting damaged_qty again.
    const soleDeptId = await getSoleDepartmentId(db);

    const [[stock]] = await db.query(
      soleDeptId
        ? `SELECT COALESCE(SUM(s.qty + s.free_qty), 0) AS totalStock
           FROM stock s
           JOIN products p ON p.id = s.product_id
           WHERE p.is_active = 1
             AND s.location_type = 'DEPARTMENT'
             AND s.location_id = ?`
        : `SELECT COALESCE(SUM(s.qty + s.free_qty), 0) AS totalStock
           FROM stock s
           JOIN products p ON p.id = s.product_id
           LEFT JOIN departments d ON s.location_type = 'DEPARTMENT' AND d.id = s.location_id
           WHERE p.is_active = 1
             AND (s.location_type = 'MAIN_STORE' OR (s.location_type = 'DEPARTMENT' AND d.is_active = 1))`,
      soleDeptId ? [soleDeptId] : []
    );

    const [[profitRow]] = await db.query(`
      SELECT COALESCE(SUM((COALESCE(si.selling_price, 0) - COALESCE(si.cost_price, 0)) * COALESCE(si.qty, 0)), 0) AS grossProfit
      FROM sales_items si
      JOIN sales_header sh ON sh.id = si.sales_id
      WHERE sh.status = 'ACTIVE'
      ${salesAliasPeriodSql}
    `);

    const [topProducts] = await db.query(`
      SELECT TOP 5
        p.product_name,
        SUM(si.qty) AS qty,
        SUM(si.amount) AS amount
      FROM sales_items si
      JOIN sales_header sh ON sh.id = si.sales_id
      JOIN products p ON p.id = si.product_id
      WHERE sh.status = 'ACTIVE'
      ${salesAliasPeriodSql}
      GROUP BY si.product_id, p.product_name
      ORDER BY qty DESC, amount DESC
    `);

    const totalSales = Math.round(Number(sales.totalSales || 0) * 100) / 100;
    const totalPurchase = Math.round(Number(purchase.totalPurchase || 0) * 100) / 100;
    const revenue = Math.round((totalSales - totalPurchase) * 100) / 100;
    const profit = Math.round((Number(profitRow.grossProfit || 0) - Number(sales.totalDiscount || 0)) * 100) / 100;

    res.json({
      success: true,
      data: {
        period,
        totalSales,
        totalPurchase,
        revenue,

        todaySales: Math.round(Number(todaySales.total || 0) * 100) / 100,
        todayPurchase: Math.round(Number(todayPurchase.total || 0) * 100) / 100,

        totalOrders: Number(sales.totalOrders || 0),
        totalBills: Number(sales.totalOrders || 0),
        totalPurchaseBills: Number(purchase.totalPurchaseBills || 0),

        totalProducts: Number(products.totalProducts || 0),
        totalSuppliers: Number(suppliers.totalSuppliers || 0),

        totalStock: Number(stock.totalStock || 0),
        profit,

        topProducts: (topProducts || []).map((tp) => ({
          product_name: tp.product_name,
          qty: Number(tp.qty || 0),
          amount: Math.round(Number(tp.amount || 0) * 100) / 100,
        })),
      }
    });

  } catch (err) {
    console.error('Dashboard Error:', err);

    res.status(500).json({
      success: false,
      message: err.message
    });
  }
};