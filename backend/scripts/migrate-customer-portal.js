#!/usr/bin/env node
/**
 * Creates customer_auth and customer_login_tokens.
 * This file is never called from server startup.
 * ENABLE_CUSTOMER_PORTAL does not run it.
 *
 * It refuses the production database. The project has no separate hosted
 * staging database, so the only accepted target is MySQL on localhost.
 */

const mysql = require("mysql2/promise");
const { statements } = require("../config/portalSchema");

function assessTarget(env, argv) {
  const args = argv || [];
  if (!args.includes("--confirm-staging")) {
    return { ok: false, reason: "Pass --confirm-staging. This migration never runs by itself." };
  }
  if (env.NODE_ENV === "production") {
    return { ok: false, reason: "NODE_ENV is production. The migration will not run." };
  }
  const staging = {
    host: String(env.STAGING_DB_HOST || "").trim(),
    port: Number(env.STAGING_DB_PORT || 3306),
    user: String(env.STAGING_DB_USER || "").trim(),
    password: String(env.STAGING_DB_PASSWORD || ""),
    database: String(env.STAGING_DB_NAME || "").trim(),
  };
  if (!staging.host || !staging.user || !staging.database) {
    return {
      ok: false,
      reason: "Set STAGING_DB_HOST, STAGING_DB_USER, STAGING_DB_PASSWORD, and STAGING_DB_NAME. Production DB_* values are ignored.",
    };
  }
  const prodHost = String(env.DB_HOST || "").trim();
  const prodName = String(env.DB_NAME || "").trim();
  const localDevDatabase = /^(localhost|127\.0\.0\.1)$/i.test(staging.host) && staging.database === "naturefit_portal_dev";
  if (!localDevDatabase && ((prodHost && staging.host === prodHost) || (prodName && staging.database === prodName))) {
    return { ok: false, reason: "The staging target matches the production database settings. Nothing was changed." };
  }
  if (/clever-cloud\.com/i.test(staging.host)) {
    return { ok: false, reason: "The staging host is the hosted production database. Nothing was changed." };
  }
  if (!/^(localhost|127\.0\.0\.1)$/i.test(staging.host)) {
    return {
      ok: false,
      reason: "Only a local staging database on localhost is allowed. No separate hosted staging database is configured.",
    };
  }
  return { ok: true, staging };
}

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
      throw new Error("The local staging database needs the existing customers table before portal tables can be added.");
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
  console.log("Local staging database: customer_auth and customer_login_tokens are ready.");
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Migration refused: ${error.message}`);
    process.exit(1);
  });
}

module.exports = { assessTarget };
