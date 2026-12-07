const db = require("../config/db.config");
const {
  ensureSalesPaymentsSchema,
  formatPaymentSummary,
  classifyPaymentMode,
  fetchPaymentsBySaleIds,
  buildPaymentModeMatchClause,
} = require("../utils/salesPayments.util");

/**
 * 1. Sales Bill Report (with payment mode breakdown, discount, tax, totals)
 * Columns: SINO, BILL DATE, BILL NO, CASH, UPI, CHEQUE, M.ORDER, DEBIT, BANK, ONLINE, DUE, DISCOUNT, TAX, TOTAL
 */
exports.getSalesReport = async (req, res) => {
  try {
    await ensureSalesPaymentsSchema();
    const filters = req.method === "POST" ? (req.body || req.query) : req.query;
    const { from_date, to_date, payment_mode, user_id } = filters || {};

    let query = `
      SELECT
        sh.id,
        sh.invoice_no,
        COALESCE(u.username, 'Counter') AS username,
        sh.receipt_date,
        COALESCE(sh.payment_mode, 'Cash') AS payment_mode,
        COALESCE(sh.discount_amount, 0) AS discount_amount,
        COALESCE(sh.gst_amount, 0) AS gst_amount,
        COALESCE(sh.gst_amount, 0) AS tax_amount,
        COALESCE(sh.bill_amount, sh.total_amount, 0) AS total_amount,
        (SELECT COUNT(*) FROM sales_items si WHERE si.sales_id = sh.id) AS total_items,
        STUFF(
          (SELECT ', ' + COALESCE(NULLIF(si.product_name, ''), p.product_name) +
                  CASE WHEN si.qty > 1 THEN ' (x' + CAST(CAST(si.qty AS INT) AS VARCHAR(20)) + ')' ELSE '' END
           FROM sales_items si
           LEFT JOIN products p ON si.product_id = p.id
           WHERE si.sales_id = sh.id
           FOR XML PATH(''), TYPE).value('.', 'NVARCHAR(MAX)'),
          1, 2, ''
        ) AS product_names,
        CASE WHEN UPPER(COALESCE(sh.payment_mode, 'Cash')) LIKE '%CASH%' OR UPPER(sh.payment_mode) = 'CA' THEN COALESCE(sh.bill_amount, sh.total_amount, 0) ELSE 0 END AS cash_amount,
        CASE WHEN UPPER(sh.payment_mode) LIKE '%UPI%' OR UPPER(sh.payment_mode) = 'UP' THEN COALESCE(sh.bill_amount, sh.total_amount, 0) ELSE 0 END AS upi_amount,
        CASE WHEN UPPER(sh.payment_mode) LIKE '%CHEQUE%' OR UPPER(sh.payment_mode) LIKE '%CHQ%' OR UPPER(sh.payment_mode) = 'CH' THEN COALESCE(sh.bill_amount, sh.total_amount, 0) ELSE 0 END AS cheque_amount,
        CASE WHEN UPPER(sh.payment_mode) LIKE '%M.ORDER%' OR UPPER(sh.payment_mode) LIKE '%MONEY ORDER%' OR UPPER(sh.payment_mode) LIKE '%MO%' THEN COALESCE(sh.bill_amount, sh.total_amount, 0) ELSE 0 END AS morder_amount,
        CASE WHEN UPPER(sh.payment_mode) LIKE '%DEBIT%' OR UPPER(sh.payment_mode) LIKE '%CARD%' OR UPPER(sh.payment_mode) = 'CD' THEN COALESCE(sh.bill_amount, sh.total_amount, 0) ELSE 0 END AS debit_amount,
        CASE WHEN UPPER(sh.payment_mode) LIKE '%BANK%' OR UPPER(sh.payment_mode) LIKE '%NEFT%' OR UPPER(sh.payment_mode) LIKE '%RTGS%' THEN COALESCE(sh.bill_amount, sh.total_amount, 0) ELSE 0 END AS bank_amount,
        CASE WHEN UPPER(sh.payment_mode) LIKE '%ONLINE%' THEN COALESCE(sh.bill_amount, sh.total_amount, 0) ELSE 0 END AS online_amount,
        CASE WHEN UPPER(sh.payment_mode) LIKE '%DUE%' OR UPPER(sh.payment_mode) LIKE '%CREDIT%' THEN COALESCE(sh.bill_amount, sh.total_amount, 0) ELSE 0 END AS due_amount
      FROM sales_header sh
      LEFT JOIN users u ON sh.created_by = u.id
      WHERE (sh.status IS NULL OR sh.status != 'CANCELLED')
    `;

    const params = [];

    if (from_date && to_date) {
      query += ` AND CAST(sh.receipt_date AS DATE) BETWEEN ? AND ?`;
      params.push(from_date, to_date);
    } else if (from_date) {
      query += ` AND CAST(sh.receipt_date AS DATE) >= ?`;
      params.push(from_date);
    } else if (to_date) {
      query += ` AND CAST(sh.receipt_date AS DATE) <= ?`;
      params.push(to_date);
    }

    if (payment_mode) {
      const pmClause = buildPaymentModeMatchClause(payment_mode, "sh");
      query += pmClause.sql;
      params.push(...pmClause.params);
    }

    if (user_id) {
      query += ` AND sh.created_by = ?`;
      params.push(user_id);
    }

    query += ` ORDER BY sh.receipt_date DESC, sh.id DESC`;

    const [rawRows] = await db.query(query, params);
    const paymentsMap = await fetchPaymentsBySaleIds(
      db,
      rawRows.map((r) => r.id),
    );

    const rows = rawRows.map((r) => {
      const rowPayments = paymentsMap.get(Number(r.id)) || [];
      if (rowPayments.length === 0) {
        return { ...r, payments: [] };
      }

      const buckets = {
        cash: 0,
        upi: 0,
        cheque: 0,
        morder: 0,
        debit: 0,
        bank: 0,
        online: 0,
        due: 0,
      };
      for (const p of rowPayments) {
        const key = classifyPaymentMode(p.payment_mode);
        if (buckets[key] !== undefined) {
          buckets[key] += Number(p.amount || 0);
        }
      }

      return {
        ...r,
        payments: rowPayments,
        payment_mode: formatPaymentSummary(rowPayments, r.payment_mode),
        cash_amount: Number(buckets.cash.toFixed(2)),
        upi_amount: Number(buckets.upi.toFixed(2)),
        cheque_amount: Number(buckets.cheque.toFixed(2)),
        morder_amount: Number(buckets.morder.toFixed(2)),
        debit_amount: Number(buckets.debit.toFixed(2)),
        bank_amount: Number(buckets.bank.toFixed(2)),
        online_amount: Number(buckets.online.toFixed(2)),
        due_amount: Number(buckets.due.toFixed(2)),
      };
    });

    const totals = rows.reduce(
      (acc, r) => {
        acc.cash += Number(r.cash_amount || 0);
        acc.upi += Number(r.upi_amount || 0);
        acc.cheque += Number(r.cheque_amount || 0);
        acc.morder += Number(r.morder_amount || 0);
        acc.debit += Number(r.debit_amount || 0);
        acc.bank += Number(r.bank_amount || 0);
        acc.online += Number(r.online_amount || 0);
        acc.due += Number(r.due_amount || 0);
        acc.discount += Number(r.discount_amount || 0);
        acc.tax += Number(r.tax_amount || 0);
        acc.total += Number(r.total_amount || 0);
        return acc;
      },
      { cash: 0, upi: 0, cheque: 0, morder: 0, debit: 0, bank: 0, online: 0, due: 0, discount: 0, tax: 0, total: 0 }
    );

    res.json({
      success: true,
      data: rows,
      totals: {
        cash: Number(totals.cash.toFixed(2)),
        upi: Number(totals.upi.toFixed(2)),
        cheque: Number(totals.cheque.toFixed(2)),
        morder: Number(totals.morder.toFixed(2)),
        debit: Number(totals.debit.toFixed(2)),
        bank: Number(totals.bank.toFixed(2)),
        online: Number(totals.online.toFixed(2)),
        due: Number(totals.due.toFixed(2)),
        discount: Number(totals.discount.toFixed(2)),
        tax: Number(totals.tax.toFixed(2)),
        total: Number(totals.total.toFixed(2)),
      },
      count: rows.length,
    });
  } catch (error) {
    console.error("GET SALES REPORT ERROR:", error);
    res.status(500).json({ success: false, message: "Failed to generate sales report", error: error.message });
  }
};

/**
 * 2. Item-Wise Sales Report
 * Columns: sl_no, invoice_no, product_name, qty, payment_mode, username, receipt_date, discount_amount, tax_amount, total_amount
 */
exports.getItemWiseSalesReport = async (req, res) => {
  try {
    await ensureSalesPaymentsSchema();
    const filters = req.method === "POST" ? (req.body || req.query) : req.query;
    const { from_date, to_date, product_id, payment_mode, user_id } = filters || {};

    let query = `
      SELECT
        si.id AS item_id,
        sh.id AS sales_id,
        sh.invoice_no,
        si.product_id,
        si.product_name,
        si.qty AS quantity,
        sh.payment_mode,
        COALESCE(u.username, 'Counter') AS username,
        sh.receipt_date,
        COALESCE(CASE WHEN ((si.qty * si.selling_price) - si.amount) > 0 THEN ((si.qty * si.selling_price) - si.amount) ELSE 0 END, 0) AS discount_amount,
        (COALESCE(si.cgst, 0) + COALESCE(si.sgst, 0)) AS tax_amount,
        si.gst_percentage,
        si.amount AS total_amount
      FROM sales_items si
      JOIN sales_header sh ON si.sales_id = sh.id
      LEFT JOIN users u ON sh.created_by = u.id
      WHERE (sh.status IS NULL OR sh.status != 'CANCELLED')
    `;

    const params = [];

    if (from_date && to_date) {
      query += ` AND CAST(sh.receipt_date AS DATE) BETWEEN ? AND ?`;
      params.push(from_date, to_date);
    } else if (from_date) {
      query += ` AND CAST(sh.receipt_date AS DATE) >= ?`;
      params.push(from_date);
    } else if (to_date) {
      query += ` AND CAST(sh.receipt_date AS DATE) <= ?`;
      params.push(to_date);
    }

    if (product_id) {
      query += ` AND si.product_id = ?`;
      params.push(product_id);
    }

    if (payment_mode) {
      const pmClause = buildPaymentModeMatchClause(payment_mode, "sh");
      query += pmClause.sql;
      params.push(...pmClause.params);
    }

    if (user_id) {
      query += ` AND sh.created_by = ?`;
      params.push(user_id);
    }

    query += ` ORDER BY sh.receipt_date DESC, sh.id DESC, si.id ASC`;

    const [rawRows] = await db.query(query, params);
    const paymentsMap = await fetchPaymentsBySaleIds(
      db,
      rawRows.map((r) => r.sales_id),
    );
    const rows = rawRows.map((r) => {
      const rowPayments = paymentsMap.get(Number(r.sales_id)) || [];
      return {
        ...r,
        payments: rowPayments,
        payment_mode: formatPaymentSummary(rowPayments, r.payment_mode),
      };
    });

    const totalQuantity = rows.reduce((sum, r) => sum + Number(r.quantity || 0), 0);
    const totalDiscount = rows.reduce((sum, r) => sum + Number(r.discount_amount || 0), 0);
    const totalTax = rows.reduce((sum, r) => sum + Number(r.tax_amount || 0), 0);
    const totalAmount = rows.reduce((sum, r) => sum + Number(r.total_amount || 0), 0);

    res.json({
      success: true,
      data: rows,
      total_quantity: totalQuantity,
      total_discount: Number(totalDiscount.toFixed(2)),
      total_tax: Number(totalTax.toFixed(2)),
      total_amount: Number(totalAmount.toFixed(2)),
      count: rows.length,
    });
  } catch (error) {
    console.error("GET ITEM-WISE SALES REPORT ERROR:", error);
    res.status(500).json({ success: false, message: "Failed to generate item-wise sales report", error: error.message });
  }
};

// Sales Bill Report alias:
exports.getSalesBillReport = exports.getSalesReport;

/**
 * 3. User-Wise Sales Report
 * Grouped by User -> aggregated by Product (Sl, Product Name, Total Qty, Cash Total, UPI Total, Total Amount)
 * with per-user totals and final grand totals.
 */
exports.getUserWiseSalesReport = async (req, res) => {
  try {
    await ensureSalesPaymentsSchema();
    const filters = req.method === "POST" ? (req.body || req.query) : req.query;
    const { from_date, to_date, user_id, product_id, product_name } = filters || {};

    let query = `
      SELECT
        si.id AS item_id,
        sh.id AS sales_id,
        sh.invoice_no,
        sh.created_by AS user_id,
        COALESCE(NULLIF(LTRIM(RTRIM(u.username)), ''), 'Counter') AS username,
        si.product_id,
        COALESCE(NULLIF(LTRIM(RTRIM(si.product_name)), ''), p.product_name, 'Item') AS product_name,
        COALESCE(si.qty, 0) AS quantity,
        COALESCE(si.amount, 0) AS total_amount,
        sh.payment_mode,
        sh.receipt_date
      FROM sales_items si
      JOIN sales_header sh ON si.sales_id = sh.id
      LEFT JOIN users u ON sh.created_by = u.id
      LEFT JOIN products p ON si.product_id = p.id
      WHERE (sh.status IS NULL OR sh.status != 'CANCELLED')
    `;

    const params = [];

    if (from_date && to_date) {
      query += ` AND CAST(sh.receipt_date AS DATE) BETWEEN ? AND ?`;
      params.push(from_date, to_date);
    } else if (from_date) {
      query += ` AND CAST(sh.receipt_date AS DATE) >= ?`;
      params.push(from_date);
    } else if (to_date) {
      query += ` AND CAST(sh.receipt_date AS DATE) <= ?`;
      params.push(to_date);
    }

    if (user_id) {
      query += ` AND sh.created_by = ?`;
      params.push(user_id);
    }

    if (product_id) {
      query += ` AND si.product_id = ?`;
      params.push(product_id);
    }

    if (product_name) {
      query += ` AND LOWER(COALESCE(NULLIF(LTRIM(RTRIM(si.product_name)), ''), p.product_name, '')) = LOWER(?)`;
      params.push(String(product_name).trim());
    }

    query += ` ORDER BY username ASC, product_name ASC, sh.id DESC`;

    const [rawRows] = await db.query(query, params);
    const paymentsMap = await fetchPaymentsBySaleIds(
      db,
      rawRows.map((r) => r.sales_id),
    );

    const allocateAmounts = (row) => {
      const amt = Math.round(Number(row.total_amount || 0) * 100) / 100;
      const entries = paymentsMap.get(Number(row.sales_id)) || [];

      if (entries.length === 0) {
        const key = classifyPaymentMode(row.payment_mode);
        return {
          cash: key === "cash" ? amt : 0,
          upi: key === "upi" ? amt : 0,
        };
      }

      const totalPaid = entries.reduce((sum, e) => sum + Number(e.amount || 0), 0);
      if (totalPaid <= 0) {
        const key = classifyPaymentMode(row.payment_mode);
        return {
          cash: key === "cash" ? amt : 0,
          upi: key === "upi" ? amt : 0,
        };
      }

      let cashBillSum = 0;
      let upiBillSum = 0;
      for (const e of entries) {
        const k = classifyPaymentMode(e.payment_mode);
        if (k === "cash") cashBillSum += Number(e.amount || 0);
        else if (k === "upi") upiBillSum += Number(e.amount || 0);
      }

      return {
        cash: Math.round((amt * (cashBillSum / totalPaid)) * 100) / 100,
        upi: Math.round((amt * (upiBillSum / totalPaid)) * 100) / 100,
      };
    };

    const userMap = new Map();
    const enrichedRows = rawRows.map((r) => {
      const split = allocateAmounts(r);
      const rowPayments = paymentsMap.get(Number(r.sales_id)) || [];
      const row = {
        ...r,
        payments: rowPayments,
        payment_mode: formatPaymentSummary(rowPayments, r.payment_mode),
        cash_amount: split.cash,
        upi_amount: split.upi,
      };

      const uKey = String(r.username || "Counter").trim().toLowerCase();
      if (!userMap.has(uKey)) {
        userMap.set(uKey, {
          user_id: r.user_id,
          username: r.username || "Counter",
          productsMap: new Map(),
          total_qty: 0,
          cash_amount: 0,
          upi_amount: 0,
          total_amount: 0,
        });
      }
      const userGroup = userMap.get(uKey);
      const pKey = String(r.product_name || "Item").trim().toLowerCase();
      if (!userGroup.productsMap.has(pKey)) {
        userGroup.productsMap.set(pKey, {
          product_id: r.product_id,
          product_name: r.product_name || "Item",
          total_qty: 0,
          cash_amount: 0,
          upi_amount: 0,
          total_amount: 0,
        });
      }
      const prodEntry = userGroup.productsMap.get(pKey);
      const qty = Number(r.quantity || 0);
      const total = Number(r.total_amount || 0);

      prodEntry.total_qty += qty;
      prodEntry.cash_amount += split.cash;
      prodEntry.upi_amount += split.upi;
      prodEntry.total_amount += total;

      userGroup.total_qty += qty;
      userGroup.cash_amount += split.cash;
      userGroup.upi_amount += split.upi;
      userGroup.total_amount += total;

      return row;
    });

    const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
    const users = Array.from(userMap.values())
      .map((u) => ({
        user_id: u.user_id,
        username: u.username,
        items: Array.from(u.productsMap.values())
          .map((it) => ({
            product_id: it.product_id,
            product_name: it.product_name,
            total_qty: round2(it.total_qty),
            cash_amount: round2(it.cash_amount),
            upi_amount: round2(it.upi_amount),
            total_amount: round2(it.total_amount),
          }))
          .sort((a, b) => a.product_name.localeCompare(b.product_name)),
        total_qty: round2(u.total_qty),
        cash_amount: round2(u.cash_amount),
        upi_amount: round2(u.upi_amount),
        total_amount: round2(u.total_amount),
      }))
      .sort((a, b) => a.username.localeCompare(b.username));

    const grandTotals = users.reduce(
      (acc, u) => {
        acc.total_qty = round2(acc.total_qty + u.total_qty);
        acc.cash_amount = round2(acc.cash_amount + u.cash_amount);
        acc.upi_amount = round2(acc.upi_amount + u.upi_amount);
        acc.total_amount = round2(acc.total_amount + u.total_amount);
        return acc;
      },
      { total_qty: 0, cash_amount: 0, upi_amount: 0, total_amount: 0 },
    );

    res.json({
      success: true,
      users,
      grand_totals: grandTotals,
      data: enrichedRows,
      count: enrichedRows.length,
    });
  } catch (error) {
    console.error("GET USER-WISE SALES REPORT ERROR:", error);
    res.status(500).json({
      success: false,
      message: "Failed to generate user-wise sales report",
      error: error.message,
    });
  }
};

