/**
 * Creates weekly menu tables on the local development database only.
 * This file is never called from server startup.
 */

const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");
const mysql = require("mysql2/promise");
const { assertLocalDatabase } = require("../lib/localGuard");
const { applyMenuSchema } = require("../config/menuSchema");

function loadDevelopmentEnv() {
  const devPath = path.join(__dirname, "../.env.development");
  if (!fs.existsSync(devPath)) throw new Error("backend/.env.development is missing.");
  Object.entries(dotenv.parse(fs.readFileSync(devPath))).forEach(([key, value]) => {
    process.env[key] = value;
  });
}

async function main() {
  loadDevelopmentEnv();
  assertLocalDatabase();
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    multipleStatements: false,
  });
  try {
    await applyMenuSchema(connection);
    console.log("Local database: weekly menu tables are ready.");
  } finally {
    await connection.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Migration refused: ${error.message}`);
    process.exit(1);
  });
}
