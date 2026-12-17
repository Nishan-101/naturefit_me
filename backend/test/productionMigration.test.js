const test = require("node:test");
const assert = require("node:assert/strict");
const { assessProductionRun, forbiddenSql } = require("../lib/productionMigration");

const ready = {
  confirmProduction: true,
  backupVerified: true,
  host: "example.clever-cloud.com",
  localFlag: "",
  sameDatabase: true,
};

test("production migration refuses to run without the explicit confirmation and a matching backup", () => {
  assert.equal(assessProductionRun({ ...ready, confirmProduction: false }).ok, false);
  assert.equal(assessProductionRun({ ...ready, backupVerified: false }).ok, false);
  assert.equal(assessProductionRun({ ...ready, sameDatabase: false }).ok, false);
  assert.equal(assessProductionRun({ ...ready, localFlag: "1" }).ok, false);
  assert.equal(assessProductionRun({ ...ready, host: "127.0.0.1" }).ok, false);
  assert.equal(assessProductionRun(ready).ok, true);
});

test("the production migration rejects destructive SQL", () => {
  assert.equal(forbiddenSql("CREATE TABLE IF NOT EXISTS customers (id INT)"), "");
  assert.equal(forbiddenSql("ALTER TABLE customers ADD COLUMN note VARCHAR(20) NULL"), "");
  assert.ok(forbiddenSql("DROP TABLE customers"));
  assert.ok(forbiddenSql("DELETE FROM customers"));
  assert.ok(forbiddenSql("TRUNCATE TABLE customers"));
  assert.ok(forbiddenSql("UPDATE customers SET full_name = 'x'"));
});
