const test = require("node:test");
const assert = require("node:assert/strict");
const { app, listen, send } = require("./support/portalHarness");

test("login is rate limited after repeated attempts", async () => {
  const server = await listen(app);
  try {
    const statuses = [];
    for (let attempt = 0; attempt < 11; attempt += 1) {
      const response = await send(server, "POST", "/api/portal/login", {
        body: { countryCode: "971", nationalNumber: "0501112233", password: "wrong-password-20" },
      });
      statuses.push(response.status);
    }
    assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401));
    assert.equal(statuses[10], 429);
  } finally {
    server.close();
  }
});
