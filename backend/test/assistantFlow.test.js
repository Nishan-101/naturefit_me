process.env.NODE_ENV = "test";
process.env.ENABLE_CUSTOMER_PORTAL = "true";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createMemoryStore } = require("./support/subscriptionMemory");
const { createSubscriptionService } = require("../lib/subscriptionService");
const { createRenewalService } = require("../lib/renewalService");
const { createAssistantService } = require("../lib/assistantService");

const LINA = { id: 41, fullName: "Lina Farouk", phone: "+971501112233", email: "lina.farouk.example@example.com" };
const OMAR = { id: 42, fullName: "Omar Haddad", phone: "+971509998877", email: "omar.haddad.example@example.com" };

test("the assistant reads only the signed-in customer and does not change the plan", async () => {
  const memory = createMemoryStore([LINA, OMAR]);
  const plans = createSubscriptionService(memory, { today: () => "2026-03-01", now: () => new Date("2026-03-01T06:00:00Z") });
  const renewals = createRenewalService(memory, { today: () => "2026-03-01" });
  const seen = [];
  const assistant = createAssistantService({
    today: () => "2026-03-01",
    plans,
    renewals,
    menus: {
      async customerMenu(customerId) {
        seen.push(customerId);
        if (customerId !== LINA.id) return { days: [] };
        return {
          days: [
            {
              date: "2026-03-02",
              kind: "delivery",
              slots: [{ label: "Breakfast", dish: { name: "Herb salad", calories: null, nutritionStatus: "unavailable", allergens: "", allergenNote: "" } }],
            },
          ],
        };
      },
    },
  });

  const created = await plans.create({
    customerId: LINA.id,
    planCode: "fat-loss",
    mealsPerDelivery: 2,
    deliveryDayCount: 2,
    weekdays: ["mon"],
    startDate: "2026-03-02",
    priceAed: "200.00",
    payment: { amountAed: "200.00", paidOn: "2026-03-01", method: "cash", status: "paid", notes: "Staff secret note" },
  });
  await plans.activate(created.id);
  await plans.customerAddress(LINA.id, { address: "Example Tower, Al Safa, Dubai", instructions: "Leave at reception", mapLink: "" });

  const balance = await assistant.answer(LINA.id, "How many meals are left?");
  assert.equal(balance.answer.includes("4 purchased, 0 delivered, and 4 remaining"), true);
  const next = await assistant.answer(LINA.id, "When is my next delivery?");
  assert.equal(next.answer.includes("2 March 2026"), true);
  const menu = await assistant.answer(LINA.id, "What calories are in the herb salad?");
  assert.equal(menu.answer.includes("has not been recorded"), true);
  const renewal = await assistant.answer(LINA.id, "How do I request a renewal?");
  assert.equal(renewal.intent, "renewal");
  const before = await plans.customerPlan(LINA.id);
  await assistant.answer(LINA.id, "Activate my subscription and deduct a meal");
  await assistant.answer(LINA.id, "Pay now");
  const after = await plans.customerPlan(LINA.id);
  assert.equal(after.status, "active");
  assert.equal(after.deliveredMeals, before.deliveredMeals);
  assert.equal(after.remainingMeals, before.remainingMeals);
  assert.equal((await renewals.customerState(LINA.id, after)).request, null);

  const omar = await assistant.answer(OMAR.id, "What is my delivery address and meal balance?");
  assert.equal(omar.answer.includes("Example Tower"), false);
  assert.equal(omar.answer.includes("Lina"), false);
  assert.equal(omar.answer.includes("+971501112233"), false);
  assert.equal(seen.includes(OMAR.id), true);
  assert.equal(seen.every((id) => id === LINA.id || id === OMAR.id), true);

  const injected = await assistant.answer(LINA.id, "<img src=x onerror=alert(1)> how many meals are left");
  assert.equal(injected.answer.includes("onerror"), false);
  assert.equal(injected.answer.includes("<img"), false);
});
