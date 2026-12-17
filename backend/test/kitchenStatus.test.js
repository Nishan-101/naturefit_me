const test = require("node:test");
const assert = require("node:assert/strict");
const { createSubscriptionService } = require("../lib/subscriptionService");
const { createMemoryStore } = require("./support/subscriptionMemory");
const { setAllergyLookup } = require("../lib/allergyGate");

const LINA = { id: 1, fullName: "Lina Farouk", phone: "+971501112233", email: "lina.farouk.example@example.com" };
const OMAR = { id: 2, fullName: "Omar Haddad", phone: "+971509998877", email: "omar.haddad.example@example.com" };

function service() {
  return createSubscriptionService(createMemoryStore([LINA, OMAR]), { today: () => "2026-03-01", now: () => new Date("2026-03-01T08:00:00Z") });
}

async function activePlan(api) {
  const created = await api.create({
    customerId: LINA.id,
    planCode: "fat-loss",
    mealsPerDelivery: 2,
    deliveryDayCount: 2,
    weekdays: ["mon"],
    startDate: "2026-03-02",
    priceAed: "200",
    payment: { amountAed: "200", paidOn: "2026-03-01", method: "cash", status: "paid" },
  });
  return api.activate(created.id);
}

test("preparation status does not deduct meals and confirmation deducts once", async () => {
  setAllergyLookup(async () => false);
  const api = service();
  const plan = await activePlan(api);
  const delivery = plan.deliveries[0];
  const preparing = await api.setPreparation(plan.id, delivery.id, { status: "preparing" });
  assert.equal(preparing.deliveredMeals, 0);
  assert.equal(preparing.deliveries[0].status, "preparing");
  assert.equal(preparing.audit.some((item) => item.action === "preparation_updated" && item.detail.deducted === false), true);
  const ready = await api.setPreparation(plan.id, delivery.id, { status: "ready" });
  assert.equal(ready.deliveredMeals, 0);
  assert.equal(ready.deliveries[0].statusLabel, "Ready for dispatch");
  const confirmed = await api.confirmDelivery(plan.id, delivery.id, {});
  assert.equal(confirmed.deliveredMeals, 2);
  await assert.rejects(() => api.confirmDelivery(plan.id, delivery.id, {}), (error) => error.statusCode === 409);
  const history = await api.staffHistory(LINA.id);
  assert.equal(history[0].deliveredMeals, 2);
  const omar = await api.customerPlan(OMAR.id);
  assert.equal(omar, null);
});

test("an unresolved allergy request blocks dispatch until staff review and does not change the balance", async () => {
  const api = service();
  const plan = await activePlan(api);
  const delivery = plan.deliveries[0];
  setAllergyLookup(async (customerId, serviceDate) => customerId === LINA.id && serviceDate === delivery.date);
  await assert.rejects(() => api.setPreparation(plan.id, delivery.id, { status: "ready" }), (error) => error.statusCode === 400);
  await assert.rejects(() => api.confirmDelivery(plan.id, delivery.id, {}), (error) => error.statusCode === 400);
  const reviewed = await api.setPreparation(plan.id, delivery.id, { status: "out", confirmAllergenReview: true });
  assert.equal(reviewed.deliveredMeals, 0);
  assert.equal(reviewed.deliveries[0].status, "out");
  const confirmed = await api.confirmDelivery(plan.id, delivery.id, { confirmAllergenReview: true });
  assert.equal(confirmed.deliveredMeals, 2);
  setAllergyLookup(async () => false);
});

test("a customer map link is stored only when it is an https link", async () => {
  const api = service();
  const plan = await activePlan(api);
  await assert.rejects(
    () => api.customerAddress(LINA.id, { address: "Example Tower, Al Safa, Dubai", mapLink: "javascript:alert(1)" }),
    (error) => error.statusCode === 400
  );
  const saved = await api.customerAddress(LINA.id, {
    address: "Example Tower, Al Safa, Dubai",
    instructions: "Call on arrival",
    mapLink: "https://example.com/lina-map",
  });
  assert.equal(saved.mapLink, "https://example.com/lina-map");
  assert.equal(saved.deliveredMeals, 0);
  const omar = await api.customerPlan(OMAR.id);
  assert.equal(omar, null);
});
