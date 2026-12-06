/**
 * Computes the next sequential numeric code starting from '1' for a master table.
 */
async function getNextSequentialCode(
  connOrDb,
  tableName,
  codeColumn,
  { activeOnly = false } = {}
) {
  const whereClause = activeOnly
    ? `WHERE [${codeColumn}] IS NOT NULL AND [is_active] = 1`
    : `WHERE [${codeColumn}] IS NOT NULL`;

  const [rows] = await connOrDb.query(
    `SELECT [${codeColumn}] AS code_val FROM [${tableName}] ${whereClause}`
  );

  let maxCode = 0;
  for (const row of rows || []) {
    const raw = String(row.code_val ?? '').trim();
    if (/^\d+$/.test(raw)) {
      const num = parseInt(raw, 10);
      if (num > maxCode) {
        maxCode = num;
      }
    }
  }

  return String(maxCode + 1);
}

module.exports = { getNextSequentialCode };
