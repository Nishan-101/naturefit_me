const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const { assertProductionSecrets } = require("../lib/productionGuard");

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
