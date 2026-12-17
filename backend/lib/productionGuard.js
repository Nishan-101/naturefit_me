const crypto = require("crypto");

const BLOCKED_SHA256 = new Set([
  "b15eee16bea0acf5fc678bb49f2783616db670ce14d7483cf200d40ea4d80a57",
  "17d126e1de3fe3f81149ff23a0e4eb76d440c9e401d5f1b24a6811eb1a2303ab",
  "46208ebcfb9502ba6fbef9224236789c2d45433752f2e2777a74d947f1c5ecb7",
  "f4b729ca48e02186a9ff6b0bd79ae74228e6e0f79058a0ec1674e87622c07109",
  "370f879a08a409320b9f6d46d6c7a72ff546e68a9af744bb64b2879f6f0e9b0c",
  "e3a5858302407e37ee23e1f78369808472a7f013de078713551d671ee8ffb2f9",
  "126f7706410088c607e0b23872bc620fa96a3436260f998528b399d92c0f721d",
  "0e5f0d8f6ce167453d265e81eff90031fadce8672f6bf983fc2b2335c719fa9a",
]);

function blocked(value) {
  const text = String(value || "");
  if (!text) return false;
  return BLOCKED_SHA256.has(crypto.createHash("sha256").update(text).digest("hex"));
}

function assertProductionSecrets(env = process.env) {
  if (env.NODE_ENV !== "production") return;
  if (env.NATUREFIT_LOCAL === "1") {
    throw new Error("Production refused to start because the local development switch is on.");
  }
  const origins = String(env.CLIENT_ORIGIN || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (!origins.length) {
    throw new Error("Production refused to start because CLIENT_ORIGIN is empty.");
  }
  if (blocked(env.ADMIN_PASSWORD) || blocked(env.SESSION_SECRET) || blocked(env.DB_PASSWORD)) {
    throw new Error("Production refused a known local, test, or placeholder secret.");
  }
}

function configurationStatus(env = process.env) {
  const password = String(env.ADMIN_PASSWORD || "");
  const portal = env.ENABLE_CUSTOMER_PORTAL;
  return {
    nodeEnv: env.NODE_ENV || "",
    appEnv: env.APP_ENV ? "set" : "missing",
    staffPassword: !password ? "missing" : password.length < 10 ? "shorter-than-10" : "configured",
    customerPortal: portal === "true" ? "on" : portal ? "not-true" : "missing",
    database: /clever-cloud\.com/i.test(env.DB_HOST || "") ? "hosted" : env.DB_HOST ? "other" : "missing",
  };
}

module.exports = { assertProductionSecrets, blocked, configurationStatus };
