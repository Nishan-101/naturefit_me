/**
 * Starts the API with backend/.env.development only.
 * Production .env values are not loaded.
 */

const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");

const backendRoot = path.join(__dirname, "..");
const devPath = path.join(backendRoot, ".env.development");
if (!fs.existsSync(devPath)) {
  console.error("Local startup refused: backend/.env.development is missing.");
  process.exit(1);
}

const devVars = dotenv.parse(fs.readFileSync(devPath));
Object.entries(devVars).forEach(([key, value]) => {
  process.env[key] = value;
});

const prodPath = path.join(backendRoot, ".env");
if (fs.existsSync(prodPath)) {
  fs.readFileSync(prodPath, "utf8")
    .split(/\r?\n/)
    .forEach((line) => {
      const match = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(line);
      if (match && process.env[match[1]] === undefined) process.env[match[1]] = "";
    });
}

require("../lib/localGuard").assertLocalDatabase();
require("../server");
