const fs = require('fs/promises');
const path = require('path');

const ATTENDANCES_SQL_PATH = path.join(__dirname, '..', 'sql', 'atendimentos.sql');

let oracleClientInitialized = false;

function getOracleDb() {
  // Carrega sob demanda para que a API continue inicializando caso o cron esteja desativado.
  // eslint-disable-next-line global-require
  return require('oracledb');
}

function initializeOracleClient(oracledb) {
  if (oracleClientInitialized || !process.env.ORACLE_CLIENT_LIB_DIR) {
    return;
  }

  oracledb.initOracleClient({ libDir: process.env.ORACLE_CLIENT_LIB_DIR });
  oracleClientInitialized = true;
}

function assertOracleConfig() {
  const missing = ['ORACLE_USER', 'ORACLE_PASSWORD', 'ORACLE_CONNECTION_STRING']
    .filter((name) => !process.env[name]);

  if (missing.length > 0) {
    throw new Error(`Variáveis ausentes no .env: ${missing.join(', ')}`);
  }
}

async function queryAttendances() {
  assertOracleConfig();
  const oracledb = getOracleDb();
  initializeOracleClient(oracledb);

  const sql = await fs.readFile(ATTENDANCES_SQL_PATH, 'utf8');
  let connection;

  try {
    connection = await oracledb.getConnection({
      user: process.env.ORACLE_USER,
      password: process.env.ORACLE_PASSWORD,
      connectString: process.env.ORACLE_CONNECTION_STRING,
    });
    const result = await connection.execute(sql, {}, {
      outFormat: oracledb.OUT_FORMAT_OBJECT,
    });
    return result.rows || [];
  } finally {
    if (connection) {
      await connection.close();
    }
  }
}

module.exports = {
  queryAttendances,
};
