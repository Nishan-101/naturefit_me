const test = require("node:test");
const assert = require("node:assert/strict");
const { buildCustomerWeek, nutritionFrom, mentionsAllergy } = require("../lib/menuRules");

test("a customer week shows their meals, vacation, and days without delivery", () => {
  const result = buildCustomerWeek({
    weekStart: "2026-12-21",
    subscription: { customerId: 1, planCode: "fat-loss", weekdays: ["mon"] },
    deliveries: [{ deliveryDate: "2026-12-21", status: "scheduled", mealsPlanned: 2 }],
    pause: null,
    assignments: [
      {
        serviceDate: "2026-12-21",
        mealSlot: "breakfast",
        planCode: "fat-loss",
        customerId: 0,
        dish: { id: 4, name: "Shared plate", calories: 400, nutritionStatus: "estimated" },
      },
      {
        serviceDate: "2026-12-21",
        mealSlot: "breakfast",
        planCode: "fat-loss",
        customerId: 1,
        dish: { id: 9, name: "Lina plate", calories: 500, nutritionStatus: "estimated" },
      },
      {
        serviceDate: "2026-12-21",
        mealSlot: "lunch",
        planCode: "balanced",
        customerId: 0,
        dish: { id: 3, name: "Other plan", calories: 300, nutritionStatus: "estimated" },
      },
    ],
  });
  const monday = result.days[0];
  const tuesday = result.days[1];
  assert.equal(monday.kind, "delivery");
  assert.equal(monday.slots.length, 2);
  assert.equal(monday.slots[0].dish.name, "Lina plate");
  assert.equal(monday.slots[1].dish, null);
  assert.equal(tuesday.kind, "off");
  const paused = buildCustomerWeek({
    weekStart: "2027-01-04",
    subscription: { customerId: 1, planCode: "fat-loss", weekdays: ["mon"] },
    deliveries: [],
    pause: { status: "active", pauseStart: "2027-01-04", resumeOn: "2027-01-11" },
    assignments: [],
  });
  assert.equal(paused.days[0].kind, "vacation");
  assert.equal(paused.days[0].slots.length, 0);
  assert.equal(paused.days[1].kind, "off");
});

test("unavailable nutrition is not filled in", () => {
  const result = nutritionFrom({ nutritionStatus: "unavailable", calories: "" });
  assert.equal(result.calories, null);
  assert.equal(result.proteinGrams, null);
});

test("an allergy note is recognised and not treated as an ordinary preference", () => {
  const { allergenConflict, needsAllergenReview } = require("../lib/menuRules");
  assert.equal(mentionsAllergy("Please avoid gluten"), true);
  assert.equal(mentionsAllergy("no fish"), true);
  assert.equal(mentionsAllergy("no milk"), true);
  assert.equal(mentionsAllergy("no wheat"), true);
  assert.equal(mentionsAllergy("shrimp"), true);
  assert.equal(mentionsAllergy("mustard"), true);
  assert.equal(mentionsAllergy("celiac"), true);
  assert.equal(mentionsAllergy("I would like the salmon bowl"), false);
  assert.equal(allergenConflict("Fish", "Contains fish"), true);
  assert.equal(allergenConflict("Gluten / wheat", "Fish"), false);
  assert.equal(allergenConflict("Gluten", "wheat flour"), true);
  assert.equal(needsAllergenReview({ requests: [], recorded: "Fish", dishLabels: ["Fish"] }), true);
  assert.equal(needsAllergenReview({ requests: [], recorded: "No known food allergies", dishLabels: ["Fish"] }), false);
});
