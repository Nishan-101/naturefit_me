const test = require("node:test");
const assert = require("node:assert/strict");
const { missingTable, rememberMissingTable } = require("../lib/missingTable");
const { incrementOrRemember } = require("../lib/persistentRateLimit");
const { withTable } = require("../models/staffSessionModel");

test("a missing table is recognized without treating other database errors as safe", () => {
  assert.equal(missingTable({ code: "ER_NO_SUCH_TABLE" }), true);
  assert.equal(missingTable({ errno: 1146 }), true);
  assert.equal(missingTable({ code: "ER_ACCESS_DENIED_ERROR" }), false);
  assert.equal(missingTable(null), false);
});

test("contact and inquiry limits stay in memory when the rate-limit table is absent", async () => {
  const absent = Object.assign(new Error("Table 'request_limits' doesn't exist"), { code: "ER_NO_SUCH_TABLE" });
  let mysqlCalls = 0;
  const readMysql = async () => {
    mysqlCalls += 1;
    throw absent;
  };
  const state = { tableMissing: false };
  const first = await incrementOrRemember("contact-form:203.0.113.8", 15 * 60 * 1000, readMysql, state);
  const second = await incrementOrRemember("contact-form:203.0.113.8", 15 * 60 * 1000, readMysql, state);
  assert.equal(first, 1);
  assert.equal(second, 2);
  assert.equal(mysqlCalls, 1);
});

test("staff sign-in stays in memory when the session table is absent", async () => {
  const absent = Object.assign(new Error("Table 'staff_sessions' doesn't exist"), { errno: 1146 });
  let mysqlCalls = 0;
  const state = { tableMissing: false };
  const saved = await withTable(
    async () => {
      mysqlCalls += 1;
      throw absent;
    },
    () => "remembered",
    state
  );
  const next = await withTable(
    async () => {
      mysqlCalls += 1;
      throw new Error("should not query again");
    },
    () => "still-remembered",
    state
  );
  assert.equal(saved, "remembered");
  assert.equal(next, "still-remembered");
  assert.equal(mysqlCalls, 1);
});

test("a real database error is not hidden", async () => {
  await assert.rejects(
    () =>
      rememberMissingTable({ tableMissing: false }, async () => {
        throw Object.assign(new Error("denied"), { code: "ER_ACCESS_DENIED_ERROR" });
      }, () => "hidden"),
    (error) => error.code === "ER_ACCESS_DENIED_ERROR"
  );
});
