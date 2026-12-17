/**
 * Creates the local development schema and fictional customers.
 * Connects only to 127.0.0.1 / naturefit_portal_dev.
 */

const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");
const mysql = require("mysql2/promise");
const { assertLocalDatabase } = require("../lib/localGuard");
const { applyBaseSchema } = require("../config/baseSchema");
const { statements: portalStatements } = require("../config/portalSchema");
const { statements: subscriptionStatements } = require("../config/subscriptionSchema");
const { statements: staffStatements } = require("../config/staffSessionSchema");
const { applyPhase4 } = require("../config/phase4Schema");
const { applyMenuSchema } = require("../config/menuSchema");
const { applyPhase6 } = require("../config/phase6Schema");
const { applyPhase7 } = require("../config/phase7Schema");

const devPath = path.join(__dirname, "../.env.development");
const devVars = dotenv.parse(fs.readFileSync(devPath));
Object.entries(devVars).forEach(([key, value]) => {
  process.env[key] = value;
});

const FICTIONAL = [
  ["+971501112233", "Lina Farouk", "lina.farouk.example@example.com"],
  ["+971509998877", "Omar Haddad", "omar.haddad.example@example.com"],
];

async function main() {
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
    await applyBaseSchema(connection);
    for (const statement of [...portalStatements, ...subscriptionStatements, ...staffStatements]) {
      await connection.query(statement);
    }
    await applyPhase4(connection);
    await applyMenuSchema(connection);
    await applyPhase6(connection);
    await applyPhase7(connection);
    for (const [phone, name, email] of FICTIONAL) {
      await connection.execute(
        `INSERT INTO customers (phone_e164, full_name, email)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE full_name = VALUES(full_name), email = VALUES(email)`,
        [phone, name, email]
      );
    }
    const [rows] = await connection.query("SELECT phone_e164, full_name FROM customers ORDER BY id");
    console.log(`Local database ${process.env.DB_NAME} is ready.`);
    rows.forEach((row) => console.log(`Fictional customer: ${row.full_name} ${row.phone_e164}`));
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(`Local setup refused: ${error.message}`);
  process.exit(1);
});
