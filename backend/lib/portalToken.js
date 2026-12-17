const crypto = require("crypto");

const TOKEN_TTL_MS = 30 * 60 * 1000;

function newToken() {
  return crypto.randomBytes(32).toString("base64url");
}

function hashToken(token) {
  return crypto.createHash("sha256").update(String(token || "")).digest("hex");
}

function portalEnabled(env = process.env) {
  if (env.ENABLE_CUSTOMER_PORTAL === "true") return true;
  if (env.ENABLE_CUSTOMER_PORTAL === "false") return false;
  return env.NODE_ENV === "production";
}

function siteBase(req) {
  const host = req && req.get ? req.get("host") || "" : "";
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return `${req.protocol}://${host}`;
  return (process.env.PUBLIC_SITE_URL || "https://naturefit.site").replace(/\/$/, "");
}

module.exports = { TOKEN_TTL_MS, newToken, hashToken, portalEnabled, siteBase };
