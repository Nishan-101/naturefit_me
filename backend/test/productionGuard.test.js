const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const { assertProductionSecrets, configurationStatus } = require("../lib/productionGuard");
const { assertDatabaseTarget } = require("../lib/localGuard");

function base() {
  return {
    NODE_ENV: "production",
    CLIENT_ORIGIN: "https://naturefit.site",
    ADMIN_PASSWORD: `staff-${crypto.randomBytes(12).toString("hex")}`,
    SESSION_SECRET: crypto.randomBytes(24).toString("hex"),
    DB_PASSWORD: `db-${crypto.randomBytes(12).toString("hex")}`,
  };
}

test("production refuses the local switch, an empty origin list, and a known test secret", () => {
  const knownLocalStaff = ["local", "staff", "password"].join("-");
  assert.equal(require("../lib/productionGuard").blocked(knownLocalStaff), true);
  assert.doesNotThrow(() => assertProductionSecrets(base()));
  assert.throws(() => assertProductionSecrets({ ...base(), NATUREFIT_LOCAL: "1" }), /local development switch/);
  assert.throws(() => assertProductionSecrets({ ...base(), CLIENT_ORIGIN: "" }), /CLIENT_ORIGIN/);
  assert.throws(() => assertProductionSecrets({ ...base(), ADMIN_PASSWORD: knownLocalStaff }), /known local/);
  assert.doesNotThrow(() => assertProductionSecrets({ ...base(), NODE_ENV: "test", ADMIN_PASSWORD: knownLocalStaff }));
});

test("configuration status reports whether the staff password and portal switch are present", () => {
  assert.equal(configurationStatus({ NODE_ENV: "production", DB_HOST: "db.clever-cloud.com" }).staffPassword, "missing");
  assert.equal(configurationStatus({ ADMIN_PASSWORD: "short", ENABLE_CUSTOMER_PORTAL: "yes" }).staffPassword, "shorter-than-10");
  assert.equal(configurationStatus({ ADMIN_PASSWORD: "short", ENABLE_CUSTOMER_PORTAL: "yes" }).customerPortal, "not-true");
  assert.equal(
    configurationStatus({ ADMIN_PASSWORD: "a-long-staff-password", ENABLE_CUSTOMER_PORTAL: "true", APP_ENV: "production" }).staffPassword,
    "configured"
  );
});

test("a hosted database stays closed unless the server is in production", () => {
  assert.throws(
    () => assertDatabaseTarget({ NODE_ENV: "development", DB_HOST: "db.example.net", DB_NAME: "app" }),
    /hosted database/
  );
  assert.doesNotThrow(() => assertDatabaseTarget({ NODE_ENV: "production", DB_HOST: "db.example.net", DB_NAME: "app" }));
  assert.doesNotThrow(() =>
    assertDatabaseTarget({ NODE_ENV: "development", DB_HOST: "127.0.0.1", DB_NAME: "naturefit_portal_dev" })
  );
});
