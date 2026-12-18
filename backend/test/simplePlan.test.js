const test = require("node:test");
const assert = require("node:assert/strict");
const { buildSchedule, counts, paymentSummary, deliveryChange, shiftForPause, planInput, isoDate, planDisplayStatus } = require("../lib/simplePlanRules");

test("twenty meals at two per Monday, Wednesday and Friday leave fourteen meals and seven days", () => {
  const schedule = buildSchedule({
    startDate: "2026-01-05",
    weekdays: ["mon", "wed", "fri"],
    totalMeals: 20,
    mealsPerDelivery: 2,
  });
  assert.equal(schedule.length, 10);
  assert.equal(schedule[0].deliveryDate, "2026-01-05");
  assert.equal(schedule[0].mealsPlanned, 2);
  const delivered = schedule.map((row, index) => ({
    ...row,
    status: index < 3 ? "delivered" : "scheduled",
    mealsDelivered: index < 3 ? 2 : 0,
  }));
  const summary = counts(delivered, 20);
  assert.equal(summary.deliveredMeals, 6);
  assert.equal(summary.remainingMeals, 14);
  assert.equal(summary.completedDays, 3);
  assert.equal(summary.remainingDays, 7);
});

test("the final delivery is smaller when meals do not divide evenly", () => {
  const schedule = buildSchedule({
    startDate: "2026-01-05",
    weekdays: ["mon"],
    totalMeals: 5,
    mealsPerDelivery: 2,
  });
  assert.deepEqual(schedule.map((row) => row.mealsPlanned), [2, 2, 1]);
});

test("skipped and cancelled deliveries do not deduct meals, and delivery cannot be confirmed twice", () => {
  const current = { status: "scheduled", mealsPlanned: 2, mealsDelivered: 0 };
  const confirmed = deliveryChange(current, "delivered", "");
  assert.equal(confirmed.delta, 2);
  const again = deliveryChange({ status: "delivered", mealsPlanned: 2, mealsDelivered: 2 }, "delivered", "again");
  assert.match(again.error, /already recorded/);
  const skipped = deliveryChange(current, "skipped", "customer away");
  assert.equal(skipped.delta, 0);
  const corrected = deliveryChange({ status: "delivered", mealsPlanned: 2, mealsDelivered: 2 }, "skipped", "marked by mistake");
  assert.equal(corrected.delta, -2);
  assert.match(deliveryChange(current, "cancelled", "no").error, /reason/);
});

test("a vacation pause keeps delivered meals and moves future deliveries", () => {
  const deliveries = [
    { deliveryDate: "2026-01-05", mealsPlanned: 2, status: "delivered" },
    { deliveryDate: "2026-01-07", mealsPlanned: 2, status: "scheduled" },
    { deliveryDate: "2026-01-09", mealsPlanned: 2, status: "scheduled" },
  ];
  const shifted = shiftForPause(deliveries, "2026-01-07", "2026-01-14", ["mon", "wed", "fri"]);
  assert.equal(shifted[0].status, "delivered");
  assert.equal(shifted[0].deliveryDate, "2026-01-05");
  assert.ok(shifted[1].deliveryDate >= "2026-01-14");
  assert.equal(shifted.filter((row) => row.status === "scheduled").length, 2);
});

test("payment balances use fils and never treat a partial payment as paid", () => {
  const summary = paymentSummary({
    originalCents: 125000,
    discountCents: 5000,
    payments: [{ amountCents: 20000 }],
  });
  assert.equal(summary.finalPrice, "1200.00");
  assert.equal(summary.paid, "200.00");
  assert.equal(summary.outstanding, "1000.00");
  assert.equal(summary.status, "partial");
});

test("an unfinished plan with no deliveries left is expired and keeps the unused meals", () => {
  assert.equal(planDisplayStatus({ status: "active", remainingMeals: 14, upcomingCount: 0 }), "expired");
  assert.equal(planDisplayStatus({ status: "active", remainingMeals: 14, upcomingCount: 7 }), "active");
  assert.equal(planDisplayStatus({ status: "completed", remainingMeals: 0, upcomingCount: 0 }), "completed");
  assert.equal(planDisplayStatus({ status: "paused", remainingMeals: 4, upcomingCount: 2 }), "paused");
});

test("database date objects stay on the Dubai calendar day", () => {
  assert.equal(isoDate(new Date(2026, 11, 23)), "2026-12-23");
  assert.equal(isoDate("2026-12-23T00:00:00.000Z"), "2026-12-23");
});

test("a custom plan rejects a discount larger than the price", () => {
  const result = planInput({
    planName: "Office lunch",
    mealsPerDelivery: 2,
    totalMeals: 4,
    weekdays: ["mon", "wed"],
    startDate: "2026-06-01",
    originalPrice: "100.00",
    discount: "150.00",
  }, "2026-05-01");
  assert.match(result.error, /discount/);
});
