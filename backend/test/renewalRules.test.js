const test = require("node:test");
const assert = require("node:assert/strict");
const rules = require("../lib/renewalRules");

test("renewal input accepts a different plan and rejects a missing weekday", () => {
  const ok = rules.renewalRequestInput({
    planCode: "balanced",
    mealsPerDelivery: 2,
    deliveryDayCount: 4,
    weekdays: ["mon", "mon"],
    notes: "Same building",
  });
  assert.equal(ok.error, undefined);
  assert.deepEqual(ok.value.weekdays, ["mon"]);
  assert.equal(ok.value.totalMeals, 8);
  assert.equal(rules.renewalRequestInput({ planCode: "fat-loss", mealsPerDelivery: 1, deliveryDayCount: 1 }).error.includes("weekday"), true);
});

test("reminder settings stay inside the allowed range", () => {
  assert.deepEqual(rules.reminderSettingsInput({ remainingMeals: 4, completionDays: 7 }).value, { remainingMeals: 4, completionDays: 7 });
  assert.equal(rules.reminderSettingsInput({ remainingMeals: 0, completionDays: 7 }).error.includes("1 to 30"), true);
  assert.equal(rules.reminderSettingsInput({ remainingMeals: 4, completionDays: 90 }).error.includes("1 to 60"), true);
});

test("low balance, completion, and expected completion are separate reminders", () => {
  const low = rules.customerReminders({
    subscription: { status: "active", remainingMeals: 4, completionDate: "2026-03-20" },
    today: "2026-03-01",
    remainingMeals: 4,
    completionDays: 7,
  });
  assert.deepEqual(low.map((item) => item.kind), ["low_balance"]);
  const soon = rules.customerReminders({
    subscription: { status: "active", remainingMeals: 12, completionDate: "2026-03-06" },
    today: "2026-03-01",
    remainingMeals: 4,
    completionDays: 7,
  });
  assert.deepEqual(soon.map((item) => item.kind), ["expected_completion"]);
  const done = rules.customerReminders({
    subscription: { status: "completed", remainingMeals: 0, completionDate: "2026-03-01" },
    today: "2026-03-01",
    remainingMeals: 4,
    completionDays: 7,
  });
  assert.equal(done[0].kind, "completion");
  assert.equal(done[0].message.includes("does not start a new plan"), true);
});

test("cancelled deliveries do not count as an overlap", () => {
  assert.equal(
    rules.schedulesOverlap(
      [{ deliveryDate: "2026-03-16", status: "scheduled" }],
      [{ deliveryDate: "2026-03-16", status: "cancelled" }]
    ),
    false
  );
  assert.equal(
    rules.schedulesOverlap(
      [{ deliveryDate: "2026-03-16", status: "scheduled" }],
      [{ deliveryDate: "2026-03-16", status: "scheduled" }]
    ),
    true
  );
});
