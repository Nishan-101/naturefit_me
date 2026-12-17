const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { buildSchedule, dubaiDate, planInput, rescheduleAroundPause, isBeforeCutoff } = require("../lib/subscriptionRules");

test("Dubai time decides the calendar date", () => {
  assert.equal(dubaiDate(new Date("2026-06-15T20:30:00Z")), "2026-06-16");
  assert.equal(dubaiDate(new Date("2026-06-15T19:30:00Z")), "2026-06-15");
});

test("a short final delivery is scheduled from the selected weekdays", () => {
  const schedule = buildSchedule({
    startDate: "2026-03-02",
    weekdays: ["mon", "wed"],
    deliveryDayCount: 4,
    mealsPerDelivery: 3,
    totalMeals: 10,
  });
  assert.deepEqual(
    schedule.deliveries.map((item) => item.mealsPlanned),
    [3, 3, 3, 1]
  );
  assert.deepEqual(
    schedule.deliveries.map((item) => item.deliveryDate),
    ["2026-03-02", "2026-03-04", "2026-03-09", "2026-03-11"]
  );
  assert.equal(schedule.completionDate, "2026-03-11");
});

test("the meal total has to use every requested delivery day", () => {
  const result = planInput(
    {
      planCode: "muscle-gain",
      mealsPerDelivery: 3,
      deliveryDayCount: 4,
      totalMeals: 5,
      weekdays: ["mon"],
      startDate: "2026-03-02",
      priceAed: "1800",
    },
    "2026-03-01"
  );
  assert.match(result.error, /10 to 12/);
});

test("subscription tables are not created during server startup", () => {
  const root = path.join(__dirname, "..");
  const server = fs.readFileSync(path.join(root, "server.js"), "utf8");
  const db = fs.readFileSync(path.join(root, "config/db.js"), "utf8");
  const schema = fs.readFileSync(path.join(root, "config/subscriptionSchema.js"), "utf8");
  assert.equal(server.includes("meal_subscriptions"), false);
  assert.equal(server.includes("subscriptionSchema"), false);
  assert.equal(server.includes("phase4Schema"), false);
  assert.equal(db.includes("meal_subscriptions"), false);
  assert.equal(schema.includes("pool"), false);
});

test("a pause keeps delivered meals and moves only unused meals", () => {
  const result = rescheduleAroundPause({
    weekdays: ["mon"],
    pauseStart: "2026-03-02",
    resumeOn: "2026-03-23",
    deliveries: [
      { id: 1, deliveryDate: "2026-03-02", mealsPlanned: 2, status: "delivered" },
      { id: 2, deliveryDate: "2026-03-09", mealsPlanned: 2, status: "scheduled" },
      { id: 3, deliveryDate: "2026-03-16", mealsPlanned: 2, status: "scheduled" },
      { id: 4, deliveryDate: "2026-03-23", mealsPlanned: 2, status: "scheduled" },
    ],
  });
  assert.equal(result.mealsMoved, 4);
  assert.deepEqual(result.movedFrom.map((item) => item.id), [2, 3]);
  assert.deepEqual(result.added.map((item) => item.deliveryDate), ["2026-03-30", "2026-04-06"]);
  assert.equal(result.completionDate, "2026-04-06");
});

test("Dubai deadline locks the next delivery after the cutoff", () => {
  assert.equal(isBeforeCutoff(new Date("2026-03-01T13:59:00Z"), "2026-03-02", "18:00"), true);
  assert.equal(isBeforeCutoff(new Date("2026-03-01T14:00:00Z"), "2026-03-02", "18:00"), false);
});
