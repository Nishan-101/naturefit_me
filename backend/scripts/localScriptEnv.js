/**
 * Loads the gitignored local development file for repeatable scripts.
 * These scripts refuse production and any database that is not the local one.
 */

const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");
const { assertLocalDatabase } = require("../lib/localGuard");

function localScriptEnv() {
  const devPath = path.join(__dirname, "../.env.development");
  if (!fs.existsSync(devPath)) throw new Error("backend/.env.development is missing.");
  Object.entries(dotenv.parse(fs.readFileSync(devPath))).forEach(([key, value]) => {
    process.env[key] = value;
  });
  if (process.env.NODE_ENV === "production") {
    throw new Error("Local script refused because NODE_ENV is production.");
  }
  assertLocalDatabase();
  const staffPassword = String(process.env.ADMIN_PASSWORD || "");
  const customerPassword = String(process.env.LOCAL_CUSTOMER_PASSWORD || "");
  if (staffPassword.length < 10 || customerPassword.length < 10) {
    throw new Error("Set ADMIN_PASSWORD and LOCAL_CUSTOMER_PASSWORD in backend/.env.development.");
  }
  return {
    base: "http://127.0.0.1:5000",
    staffPassword,
    customerPassword,
  };
}

module.exports = { localScriptEnv };
