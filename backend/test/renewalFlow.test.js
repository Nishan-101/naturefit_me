process.env.NODE_ENV = "test";
process.env.ENABLE_CUSTOMER_PORTAL = "true";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createMemoryStore } = require("./support/subscriptionMemory");
const { createSubscriptionService } = require("../lib/subscriptionService");
const { createRenewalService } = require("../lib/renewalService");

const LINA = { id: 41, fullName: "Lina Farouk", phone: "+971501112233", email: "lina.farouk.example@example.com" };
const OMAR = { id: 42, fullName: "Omar Haddad", phone: "+971509998877", email: "omar.haddad.example@example.com" };

function fail(error) {
  return error;
}

test("queued renewal keeps the active plan, history, and separate meal balance", async () => {
  const memory = createMemoryStore([LINA, OMAR]);
  const plans = createSubscriptionService(memory, { today: () => "2026-03-01", now: () => new Date("2026-03-01T06:00:00Z") });
  const renewals = createRenewalService(memory, { today: () => "2026-03-01" });
  const created = await plans.create({
    customerId: LINA.id,
    planCode: "fat-loss",
    mealsPerDelivery: 2,
    deliveryDayCount: 2,
    weekdays: ["mon"],
    startDate: "2026-03-02",
    priceAed: "200.00",
    payment: { amountAed: "200.00", paidOn: "2026-03-01", method: "cash", status: "paid" },
  });
  const active = await plans.activate(created.id);
  assert.equal(active.status, "active");
  assert.equal(active.remainingMeals, 4);

  const early = await renewals.requestRenewal(LINA.id, {
    planCode: "balanced",
    mealsPerDelivery: 1,
    deliveryDayCount: 2,
    weekdays: ["mon"],
    notes: "Please call before delivery",
  });
  assert.equal(early.request.status, "pending");
  assert.equal(early.confirmation.includes("does not take payment"), true);
  const duplicate = await renewals.requestRenewal(LINA.id, {
    planCode: "fat-loss",
    mealsPerDelivery: 1,
    deliveryDayCount: 1,
    weekdays: ["tue"],
  }).catch(fail);
  assert.equal(duplicate.statusCode, 409);

  const withdrawn = await renewals.withdraw(LINA.id, early.request.id);
  assert.equal(withdrawn.request.status, "withdrawn");
  const again = await renewals.requestRenewal(LINA.id, {
    planCode: "balanced",
    mealsPerDelivery: 1,
    deliveryDayCount: 2,
    weekdays: ["mon"],
    notes: "After the current plan",
  });
  const stranger = await renewals.withdraw(OMAR.id, again.request.id).catch(fail);
  assert.equal(stranger.statusCode, 404);

  const quoted = await renewals.quote(again.request.id, { priceAed: "180.00" });
  assert.equal(quoted.status, "awaiting_payment");
  const still = await plans.customerPlan(LINA.id);
  assert.equal(still.status, "active");
  assert.equal(still.remainingMeals, 4);
  assert.equal(still.id, created.id);
  const blocked = await renewals.activateQueued(again.request.id).catch(fail);
  assert.equal(blocked.statusCode, 400);

  const queuedId = quoted.queuedSubscriptionId;
  await plans.addPayment(queuedId, { amountAed: "50.00", paidOn: "2026-03-01", method: "cash", status: "partial" });
  const partial = await renewals.customerState(LINA.id, still);
  assert.equal(partial.request.status, "awaiting_payment");
  const partialActivate = await renewals.activateQueued(again.request.id).catch(fail);
  assert.equal(partialActivate.statusCode, 400);

  await plans.addPayment(queuedId, { amountAed: "130.00", paidOn: "2026-03-01", method: "bank-transfer", status: "paid" });
  const confirmed = await renewals.customerState(LINA.id, still);
  assert.equal(confirmed.request.status, "confirmed");
  assert.equal(confirmed.nextPlan.status, "queued");
  const whileActive = await renewals.activateQueued(again.request.id).catch(fail);
  assert.equal(whileActive.statusCode, 409);

  const paused = await plans.customerPause(LINA.id, { pauseStart: "2026-03-02", resumeOn: "2026-03-16" });
  assert.ok(paused.completionDate > "2026-03-09");
  const overlap = await renewals.activateQueued(again.request.id).catch(fail);
  assert.equal(overlap.statusCode, 409);

  let current = paused;
  for (const delivery of current.deliveries.filter((item) => item.status === "scheduled")) {
    current = await plans.confirmDelivery(current.id, delivery.id, {});
  }
  assert.equal(current.status, "completed");
  assert.equal(current.deliveredMeals, 4);
  const collided = await renewals.activateQueued(again.request.id).catch(fail);
  assert.equal(collided.statusCode, 400);

  await renewals.shiftQueued(again.request.id);
  const activated = await renewals.activateQueued(again.request.id);
  assert.equal(activated.status, "activated");
  const next = await plans.customerPlan(LINA.id);
  assert.equal(next.status, "active");
  assert.equal(next.deliveredMeals, 0);
  assert.equal(next.purchasedMeals, 2);
  assert.notEqual(next.id, created.id);
  const history = await plans.staffHistory(LINA.id);
  const previous = history.find((item) => item.id === created.id);
  assert.equal(previous.status, "completed");
  assert.equal(previous.deliveredMeals, 4);
  assert.equal(previous.payments.length, 1);

  const omar = await renewals.customerState(OMAR.id, null);
  assert.equal(omar.request, null);
  assert.equal(JSON.stringify(omar).includes("Lina"), false);
  assert.equal(JSON.stringify(omar).includes("Example Tower"), false);

  const firstSend = await renewals.sendDueReminders(async () => {});
  const secondSend = await renewals.sendDueReminders(async () => {});
  assert.ok(firstSend.sent >= 1);
  assert.equal(secondSend.sent, 0);
  assert.ok(secondSend.skipped >= 1);

  const fresh = await renewals.requestRenewal(OMAR.id, {
    planCode: "lifestyle",
    mealsPerDelivery: 1,
    deliveryDayCount: 1,
    weekdays: ["fri"],
  }).catch(fail);
  assert.equal(fresh.statusCode, 400);
});
