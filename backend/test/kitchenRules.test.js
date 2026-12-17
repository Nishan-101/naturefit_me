const test = require("node:test");
const assert = require("node:assert/strict");
const { buildKitchenSheet, buildDeliveryList, kitchenCsv, deliveryCsv } = require("../lib/kitchenRules");

const date = "2027-02-01";

function dish(id, name, allergens) {
  return { id, name, allergens: allergens || "" };
}

const lina = {
  subscriptionId: 2,
  customerId: 1,
  customerName: "Lina Farouk",
  phone: "+971501112233",
  planCode: "fat-loss",
  address: "Example Tower, Al Safa, Dubai",
  instructions: "Leave at reception",
  mapLink: "https://example.com/lina-map",
  allergies: ["Gluten"],
  diet: "",
  dislikes: "",
  delivery: { id: 11, deliveryDate: date, mealsPlanned: 2, status: "scheduled", note: "" },
  pause: null,
};

const omar = {
  subscriptionId: 3,
  customerId: 2,
  customerName: "Omar Haddad",
  phone: "+971509998877",
  planCode: "balanced",
  address: "Example Villa 4, Al Safa, Dubai",
  instructions: "",
  mapLink: "javascript:alert(1)",
  allergies: ["No known food allergies"],
  delivery: { id: 21, deliveryDate: date, mealsPlanned: 2, status: "scheduled", note: "" },
  pause: { status: "active", pauseStart: "2027-02-01", resumeOn: "2027-02-08" },
};

const assignments = [
  { serviceDate: date, mealSlot: "breakfast", planCode: "fat-loss", customerId: 0, dish: dish(4, "Shared plate") },
  { serviceDate: date, mealSlot: "breakfast", planCode: "fat-loss", customerId: 1, dish: dish(9, "Lina bowl", "Fish") },
  { serviceDate: date, mealSlot: "breakfast", planCode: "balanced", customerId: 0, dish: dish(3, "Omar plate") },
];

const requests = [
  { customerId: 1, serviceDate: date, mealSlot: "breakfast", status: "approved", mentionsAllergy: false, note: "Please swap in the chicken bowl." },
  { customerId: 1, serviceDate: date, mealSlot: "lunch", status: "pending", mentionsAllergy: true, note: "I have a gluten allergy." },
];

test("preparation counts use Lina's published custom dish and leave Omar's vacation out", () => {
  const sheet = buildKitchenSheet({ date, rows: [lina, omar], assignments, requests });
  assert.equal(sheet.customers, 1);
  assert.equal(sheet.meals, 2);
  assert.equal(sheet.byDish.length, 1);
  assert.equal(sheet.byDish[0].name, "Lina bowl");
  assert.equal(sheet.byDish[0].quantity, 1);
  assert.equal(sheet.byPlan[0].planName, "Fat Loss");
  assert.equal(sheet.byPlan[0].meals, 2);
  assert.equal(sheet.bySlot.find((item) => item.slot === "breakfast").assigned, 1);
  assert.equal(sheet.bySlot.find((item) => item.slot === "lunch").missing, 1);
  assert.equal(sheet.customisations[0].dishName, "Lina bowl");
  assert.equal(sheet.rows[0].slots[0].dishName, "Lina bowl");
  assert.equal(sheet.preferences[0].dishName, "Lina bowl");
  assert.equal(sheet.missing[0].slot, "Lunch");
  assert.equal(sheet.excluded[0].customerName, "Omar Haddad");
  assert.equal(sheet.excluded[0].reason, "Vacation");
  assert.equal(sheet.rows[0].unresolvedAllergy, true);
  assert.ok(sheet.alerts.some((item) => item.kind === "allergy-request"));
  assert.ok(sheet.alerts.some((item) => item.kind === "recorded-diet"));
  assert.equal(JSON.stringify(sheet).includes("Omar plate"), false);
  const csv = kitchenCsv(sheet);
  assert.equal(csv.includes("+971"), false);
  assert.equal(csv.includes("Al Safa"), false);
  assert.equal(csv.includes("Lina bowl"), true);
  assert.equal(csv.includes("Missing dish"), true);
});

test("cancelled and confirmed deliveries stay out of the preparation total", () => {
  const cancelled = { ...omar, pause: null, delivery: { ...omar.delivery, status: "cancelled" } };
  const confirmed = { ...lina, delivery: { ...lina.delivery, id: 12, status: "delivered" } };
  const sheet = buildKitchenSheet({ date, rows: [cancelled, confirmed], assignments, requests: [] });
  assert.equal(sheet.customers, 0);
  assert.equal(sheet.meals, 0);
  assert.deepEqual(sheet.excluded.map((item) => item.reason).sort(), ["Already confirmed", "Cancelled"]);
});

test("delivery lists keep Lina and Omar apart and ignore an unsafe map link", () => {
  const activeOmar = { ...omar, pause: null };
  const list = buildDeliveryList({
    date,
    area: "villa",
    status: "scheduled",
    rows: [lina, activeOmar],
    assignments,
    history: [{ subscriptionId: 3, action: "preparation_updated", detail: { deliveryId: 21, to: "preparing" }, createdAt: "2027-02-01" }],
  });
  assert.equal(list.deliveries.length, 1);
  assert.equal(list.deliveries[0].customerName, "Omar Haddad");
  assert.equal(list.deliveries[0].mapLink, "");
  assert.equal(list.deliveries[0].dishes[0].dishName, "Omar plate");
  assert.equal(deliveryCsv(list).includes("Lina Farouk"), false);
  const linaOnly = buildDeliveryList({ date, area: "", status: "", rows: [lina], assignments, history: [] });
  assert.equal(linaOnly.deliveries[0].mapLink, "https://example.com/lina-map");
  assert.equal(linaOnly.deliveries[0].phone, "+971501112233");
});
