/**
 * Applies pause, address, deadline, and rate-limit tables to the local database.
 * This file is never called from server startup.
 * It reads backend/.env.development only.
 */

const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");
const mysql = require("mysql2/promise");
const { assertLocalDatabase } = require("../lib/localGuard");
const { applyPhase4 } = require("../config/phase4Schema");

function loadDevelopmentEnv() {
  const devPath = path.join(__dirname, "../.env.development");
  if (!fs.existsSync(devPath)) {
    throw new Error("backend/.env.development is missing.");
  }
  const devVars = dotenv.parse(fs.readFileSync(devPath));
  Object.entries(devVars).forEach(([key, value]) => {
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
    const [tables] = await connection.query("SHOW TABLES LIKE 'meal_subscriptions'");
    if (!tables.length) {
      throw new Error("Apply the subscription migration before the phase 4 migration.");
    }
    await applyPhase4(connection);
    console.log("Local database: pause, address, deadline, and rate-limit tables are ready.");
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

module.exports = { applyPhase4 };
