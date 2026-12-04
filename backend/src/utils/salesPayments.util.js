const db = require("../config/db.config");

let schemaReadyPromise = null;

/**
 * Ensures the sales_payments table exists and widens sales_header.payment_mode
 * if needed so split payment summaries (e.g. "Cash - 20, UPI - 30") fit safely.
 */
async function ensureSalesPaymentsSchema() {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await db.query(`
        IF OBJECT_ID(N'dbo.sales_payments', N'U') IS NULL
        BEGIN
          CREATE TABLE [dbo].[sales_payments] (
            [id] INT IDENTITY(1,1) PRIMARY KEY,
            [sales_id] INT NOT NULL,
            [payment_mode] NVARCHAR(50) NOT NULL,
            [amount] DECIMAL(18,2) NOT NULL DEFAULT 0,
            [cheque_date] NVARCHAR(50) NULL,
            [cheque_no] NVARCHAR(50) NULL,
            [bank_name] NVARCHAR(100) NULL,
            [created_at] DATETIME2 DEFAULT GETDATE()
          );
          CREATE NONCLUSTERED INDEX [idx_sales_payments_sales_id]
            ON [dbo].[sales_payments] ([sales_id]);
        END
      `);

      try {
        const [cols] = await db.query(
          `SELECT CHARACTER_MAXIMUM_LENGTH AS max_len
           FROM INFORMATION_SCHEMA.COLUMNS
           WHERE TABLE_NAME = 'sales_header' AND COLUMN_NAME = 'payment_mode'`
        );
        const maxLen = cols?.[0]?.max_len;
        if (typeof maxLen === "number" && maxLen > 0 && maxLen < 255) {
          await db.query(
            `ALTER TABLE [dbo].[sales_header] ALTER COLUMN [payment_mode] NVARCHAR(255) NULL`
          );
        }
      } catch (alterErr) {
        // Ignore if a constraint prevents altering the column width
        console.warn("Could not alter sales_header.payment_mode:", alterErr.message);
      }
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}

function formatCompactAmount(value) {
  const num = Math.round((Number(value) || 0) * 100) / 100;
  if (Math.abs(num - Math.round(num)) < 1e-9) {
    return String(Math.round(num));
  }
  return num.toFixed(2);
}

function normalizePaymentsInput(payload = {}) {
  const rawList = Array.isArray(payload.payments) ? payload.payments : [];
  const normalized = rawList
    .map((p) => ({
      payment_mode: String(p?.payment_mode || "").trim(),
      amount: Math.round((Number(p?.amount) || 0) * 100) / 100,
      cheque_date: p?.cheque_date || null,
      cheque_no: p?.cheque_no || null,
      bank_name: p?.bank_name || null,
    }))
    .filter((p) => p.payment_mode && p.amount > 0);

  if (normalized.length > 0) {
    return normalized;
  }

  const fallbackMode = String(payload.payment_mode || "Cash").trim() || "Cash";
  const fallbackAmt =
    Math.round((Number(payload.bill_amount ?? payload.total_amount ?? 0) || 0) * 100) / 100;

  return [
    {
      payment_mode: fallbackMode,
      amount: fallbackAmt,
      cheque_date: payload.cheque_date || null,
      cheque_no: payload.cheque_no || null,
      bank_name: payload.bank_name || null,
    },
  ];
}

function formatPaymentSummary(payments, fallbackMode = "Cash") {
  if (!Array.isArray(payments) || payments.length === 0) {
    return fallbackMode || "Cash";
  }
  if (payments.length === 1) {
    return payments[0].payment_mode || fallbackMode || "Cash";
  }
  return payments
    .map((p) => `${p.payment_mode} - ${formatCompactAmount(p.amount)}`)
    .join(", ");
}

function classifyPaymentMode(mode) {
  const upper = String(mode || "Cash").trim().toUpperCase();
  if (upper === "CA" || upper.includes("CASH")) return "cash";
  if (upper === "UP" || upper.includes("UPI")) return "upi";
  if (upper === "CH" || upper.includes("CHEQUE") || upper.includes("CHQ")) return "cheque";
  if (upper.includes("M.ORDER") || upper.includes("MONEY ORDER") || upper.includes("MO")) return "morder";
  if (upper === "CD" || upper.includes("DEBIT") || upper.includes("CARD")) return "debit";
  if (upper.includes("BANK") || upper.includes("NEFT") || upper.includes("RTGS")) return "bank";
  if (upper.includes("ONLINE")) return "online";
  if (upper.includes("DUE") || upper.includes("CREDIT")) return "due";
  return "other";
}

async function fetchPaymentsBySaleIds(queryable, saleIds) {
  const map = new Map();
  const uniqueIds = [...new Set((saleIds || []).map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  if (uniqueIds.length === 0) return map;

  const batchSize = 500;
  for (let i = 0; i < uniqueIds.length; i += batchSize) {
    const batch = uniqueIds.slice(i, i + batchSize);
    const [rows] = await queryable.query(
      `SELECT id, sales_id, payment_mode, amount, cheque_date, cheque_no, bank_name
       FROM sales_payments
       WHERE sales_id IN (?)
       ORDER BY id ASC`,
      [batch]
    );

    for (const row of rows || []) {
      const sid = Number(row.sales_id);
      if (!map.has(sid)) map.set(sid, []);
      map.get(sid).push({
        id: row.id,
        sales_id: sid,
        payment_mode: row.payment_mode,
        amount: Number(row.amount || 0),
        cheque_date: row.cheque_date || null,
        cheque_no: row.cheque_no || null,
        bank_name: row.bank_name || null,
      });
    }
  }
  return map;
}

function buildPaymentModeMatchClause(modeFilter, tableAlias = "sh") {
  const upper = String(modeFilter || "").trim().toUpperCase();
  const patterns = [];
  if (upper === "CA" || upper === "CASH") {
    patterns.push("%CASH%", "CA");
  } else if (upper === "UP" || upper === "UPI") {
    patterns.push("%UPI%", "UP");
  } else if (upper === "CD" || upper === "CARD" || upper === "DEBIT") {
    patterns.push("%CARD%", "%DEBIT%", "CD");
  } else if (upper === "CH" || upper === "CHEQUE") {
    patterns.push("%CHEQUE%", "%CHQ%", "CH");
  } else {
    patterns.push(`%${upper}%`);
  }

  const spChecks = patterns.map(() => `UPPER(sp.payment_mode) LIKE ?`).join(" OR ");
  const shChecks = patterns.map(() => `UPPER(${tableAlias}.payment_mode) LIKE ?`).join(" OR ");

  return {
    sql: ` AND (EXISTS (SELECT 1 FROM sales_payments sp WHERE sp.sales_id = ${tableAlias}.id AND (${spChecks})) OR (${shChecks}))`,
    params: [...patterns, ...patterns],
  };
}

module.exports = {
  ensureSalesPaymentsSchema,
  formatCompactAmount,
  normalizePaymentsInput,
  formatPaymentSummary,
  classifyPaymentMode,
  fetchPaymentsBySaleIds,
  buildPaymentModeMatchClause,
};
