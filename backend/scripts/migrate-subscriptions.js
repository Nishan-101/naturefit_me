#!/usr/bin/env node
/**
 * Creates meal subscription, payment, delivery, and audit tables.
 * This file is never called from server startup.
 * It uses the same local-only guard as the customer portal migration.
 */

const mysql = require("mysql2/promise");
const { statements } = require("../config/subscriptionSchema");
const { assessTarget } = require("./migrate-customer-portal");

async function migrate(staging) {
  const connection = await mysql.createConnection({
    host: staging.host,
    port: staging.port,
    user: staging.user,
    password: staging.password,
    database: staging.database,
    multipleStatements: false,
  });
  try {
    const [tables] = await connection.query("SHOW TABLES LIKE 'customers'");
    if (!tables.length) {
      throw new Error("The local database needs the existing customers table before subscriptions can be added.");
    }
    for (const statement of statements) {
      await connection.query(statement);
    }
  } finally {
    await connection.end();
  }
}

async function main() {
  require("dotenv").config();
  const decision = assessTarget(process.env, process.argv);
  if (!decision.ok) {
    console.error(`Migration refused: ${decision.reason}`);
    process.exit(1);
  }
  await migrate(decision.staging);
  console.log("Local database: meal subscription tables are ready.");
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Migration refused: ${error.message}`);
    process.exit(1);
  });
}

module.exports = { assessTarget };
