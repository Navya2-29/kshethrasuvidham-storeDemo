const sql = require('mssql');

/**
 * MSSQL Database Configuration & Connection Pool
 */
const config = {
  user: process.env.DB_USER || 'sa',
  password: process.env.DB_PASSWORD || '',
  server: process.env.DB_SERVER || process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '1433', 10),
  database: process.env.DB_NAME || 'storedemo',
  options: {
    encrypt: process.env.DB_ENCRYPT === 'true',
    trustServerCertificate: process.env.DB_TRUST_SERVER_CERTIFICATE !== 'false',
    enableArithAbort: true,
  },
  pool: {
    max: 10,
    min: 0,
    idleTimeoutMillis: 30000,
  },
};

const pool = new sql.ConnectionPool(config);
const poolConnect = pool.connect();

poolConnect
  .then(() => {
    console.log(`Connected to MSSQL Database [${config.database}] on ${config.server}:${config.port}`);
  })
  .catch((err) => {
    console.error('MSSQL Connection Error:', err.message);
  });

function bindSingleParam(request, paramName, value) {
  if (value === undefined || value === null) {
    request.input(paramName, sql.NVarChar, null);
  } else if (typeof value === 'number') {
    if (Number.isInteger(value)) {
      if (value < -2147483648 || value > 2147483647) {
        request.input(paramName, sql.BigInt, value);
      } else {
        request.input(paramName, sql.Int, value);
      }
    } else {
      request.input(paramName, sql.Decimal(18, 4), value);
    }
  } else if (typeof value === 'boolean') {
    request.input(paramName, sql.Bit, value ? 1 : 0);
  } else if (value instanceof Date) {
    request.input(paramName, sql.DateTime2, value);
  } else if (Buffer.isBuffer(value)) {
    request.input(paramName, sql.VarBinary, value);
  } else if (typeof value === 'object') {
    request.input(paramName, sql.NVarChar, JSON.stringify(value));
  } else {
    request.input(paramName, sql.NVarChar, String(value));
  }
}

/**
 * Transforms MySQL-style queries with '?' placeholders into MSSQL '@p0', '@p1' parameters
 */
function prepareMssqlRequest(request, sqlText, params = []) {
  const paramArray = Array.isArray(params)
    ? params
    : (params !== undefined && params !== null ? [params] : []);

  let paramIndex = 0;
  let paramCounter = 0;

  // Replace ? with @p0, @p1, ... (automatically expanding nested arrays for `IN (?)`)
  let transformedSql = sqlText.replace(/\?/g, () => {
    let value = paramArray[paramIndex];
    paramIndex++;

    if (Array.isArray(value)) {
      if (value.length === 0) {
        return 'NULL';
      }
      return value.map((item) => {
        const pName = `p${paramCounter++}`;
        bindSingleParam(request, pName, item);
        return `@${pName}`;
      }).join(', ');
    }

    const paramName = `p${paramCounter++}`;
    bindSingleParam(request, paramName, value);
    return `@${paramName}`;
  });

  // Common syntax transformations
  transformedSql = transformedSql
    .replace(/\bNOW\(\)/gi, 'GETDATE()')
    .replace(/\bCURDATE\(\)/gi, 'CAST(GETDATE() AS DATE)')
    .replace(/\bCURRENT_DATE\b/gi, 'CAST(GETDATE() AS DATE)')
    .replace(/\bIFNULL\(/gi, 'COALESCE(')
    .replace(/\bDATE\(([^()]+)\)/gi, 'CAST($1 AS DATE)');

  // Translate MySQL SHOW COLUMNS FROM table LIKE 'col'
  const showColsMatch = transformedSql.match(/SHOW\s+COLUMNS\s+FROM\s+([^\s]+)\s+LIKE\s+'([^']+)'/i);
  if (showColsMatch) {
    const tbl = showColsMatch[1].replace(/[`[\]]/g, '');
    const cl = showColsMatch[2];
    transformedSql = `SELECT COLUMN_NAME AS [Field] FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = '${tbl}' AND COLUMN_NAME = '${cl}'`;
  }

  return transformedSql;
}

/**
 * Unified query method compatible with mysql2 destructuring:
 * const [rows, result] = await db.query(sql, params);
 */
async function query(sqlText, params = []) {
  await poolConnect;
  const request = pool.request();
  const transformedSql = prepareMssqlRequest(request, sqlText, params);

  // If this is an INSERT statement and doesn't ask for SCOPE_IDENTITY, append it
  const isInsert = /^\s*INSERT\s+INTO\b/i.test(transformedSql);
  const finalSql = isInsert && !/SCOPE_IDENTITY/i.test(transformedSql)
    ? `${transformedSql};\nSELECT SCOPE_IDENTITY() AS insertId;`
    : transformedSql;

  try {
    const result = await request.query(finalSql);

    let rows = [];
    let insertId = 0;

    if (result.recordsets && result.recordsets.length > 0) {
      if (isInsert) {
        const lastSet = result.recordsets[result.recordsets.length - 1];
        if (lastSet && lastSet[0] && lastSet[0].insertId !== undefined) {
          insertId = lastSet[0].insertId;
        }
        rows = result.recordsets[0] || [];
      } else {
        rows = result.recordset || [];
      }
    } else if (result.recordset) {
      rows = result.recordset;
    }

    const affectedRows = (result.rowsAffected && result.rowsAffected.length > 0)
      ? result.rowsAffected.reduce((a, b) => a + b, 0)
      : 0;

    const meta = {
      insertId: insertId || (result.recordset?.[0]?.insertId ?? 0),
      affectedRows,
      rowsAffected: result.rowsAffected,
    };

    return [rows, meta];
  } catch (err) {
    console.error('MSSQL Query Error:', err.message);
    console.error('Failed Query:', finalSql);
    console.error('Parameters:', params);
    throw err;
  }
}

/**
 * Unified transaction connection compatible with mysql2:
 * const conn = await db.getConnection();
 * await conn.beginTransaction();
 * await conn.query(...);
 * await conn.commit();
 * await conn.rollback();
 * conn.release();
 */
async function getConnection() {
  await poolConnect;
  const transaction = new sql.Transaction(pool);
  let inTransaction = false;

  return {
    async beginTransaction() {
      await transaction.begin();
      inTransaction = true;
    },

    async query(sqlText, params = []) {
      const request = inTransaction ? new sql.Request(transaction) : pool.request();
      const transformedSql = prepareMssqlRequest(request, sqlText, params);

      const isInsert = /^\s*INSERT\s+INTO\b/i.test(transformedSql);
      const finalSql = isInsert && !/SCOPE_IDENTITY/i.test(transformedSql)
        ? `${transformedSql};\nSELECT SCOPE_IDENTITY() AS insertId;`
        : transformedSql;

      try {
        const result = await request.query(finalSql);

        let rows = [];
        let insertId = 0;

        if (result.recordsets && result.recordsets.length > 0) {
          if (isInsert) {
            const lastSet = result.recordsets[result.recordsets.length - 1];
            if (lastSet && lastSet[0] && lastSet[0].insertId !== undefined) {
              insertId = lastSet[0].insertId;
            }
            rows = result.recordsets[0] || [];
          } else {
            rows = result.recordset || [];
          }
        } else if (result.recordset) {
          rows = result.recordset;
        }

        const affectedRows = (result.rowsAffected && result.rowsAffected.length > 0)
          ? result.rowsAffected.reduce((a, b) => a + b, 0)
          : 0;

        const meta = {
          insertId: insertId || (result.recordset?.[0]?.insertId ?? 0),
          affectedRows,
          rowsAffected: result.rowsAffected,
        };

        return [rows, meta];
      } catch (err) {
        console.error('MSSQL Transaction Query Error:', err.message);
        console.error('Failed Query:', finalSql);
        console.error('Parameters:', params);
        throw err;
      }
    },

    async commit() {
      if (inTransaction) {
        await transaction.commit();
        inTransaction = false;
      }
    },

    async rollback() {
      if (inTransaction) {
        try {
          await transaction.rollback();
        } catch (err) {
          // ignore if already aborted
        }
        inTransaction = false;
      }
    },

    release() {
      // Transaction connections are pooled automatically by mssql
    },
  };
}

module.exports = {
  query,
  getConnection,
  pool,
  sql,
};
