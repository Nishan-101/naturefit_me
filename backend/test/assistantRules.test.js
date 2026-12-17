const test = require("node:test");
const assert = require("node:assert/strict");
const { questionInput, answerQuestion } = require("../lib/assistantRules");

const today = "2026-03-01";
const context = {
  today,
  subscription: {
    planName: "Fat Loss",
    status: "active",
    weekdays: ["Monday"],
    mealsPerDelivery: 2,
    purchasedMeals: 8,
    deliveredMeals: 2,
    remainingMeals: 6,
    startDate: "2026-03-02",
    completionDate: "2026-03-30",
    priceAed: "200.00",
    address: "Example Tower, Al Safa, Dubai",
    deadline: "18:00",
    pause: null,
    upcoming: [{ date: "2026-03-02", status: "scheduled", statusLabel: "Scheduled" }],
    history: [{ date: "2026-02-23", status: "delivered", statusLabel: "Delivered" }],
    payments: [{ paidOn: "2026-03-01", amountAed: "50.00", method: "cash", methodLabel: "Cash", notes: "Staff secret note" }],
  },
  menu: {
    days: [
      {
        date: "2026-03-02",
        kind: "delivery",
        slots: [
          { label: "Breakfast", dish: { name: "Herb salad", calories: null, proteinGrams: null, nutritionStatus: "unavailable", allergens: "", allergenNote: "" } },
          { label: "Lunch", dish: { name: "Omega bowl", calories: 608, proteinGrams: 40, carbohydratesGrams: 30, fatsGrams: 20, nutritionStatus: "estimated", allergens: "Fish", allergenNote: "Contains fish" } },
        ],
      },
    ],
  },
  renewal: { request: { status: "pending", statusLabel: "Pending", planName: "Balanced Diet" }, nextPlan: null },
};

test("questions must be short text", () => {
  assert.equal(questionInput("").error.includes("Enter"), true);
  assert.equal(questionInput(12).error.includes("Enter"), true);
  assert.equal(questionInput("a".repeat(301)).error.includes("300"), true);
  assert.equal(questionInput("  How many meals are left? ").value, "How many meals are left?");
});

test("the assistant uses recorded figures and refuses medical or payment actions", () => {
  const meals = answerQuestion("How many meals do I have left?", context);
  assert.equal(meals.answer.includes("8 purchased, 2 delivered, and 6 remaining"), true);

  const salad = answerQuestion("How many calories are in the herb salad?", context);
  assert.equal(salad.answer.includes("has not been recorded"), true);
  assert.equal(salad.answer.includes("608"), false);

  const fish = answerQuestion("Is the omega bowl safe for a nut allergy?", context);
  assert.equal(fish.answer.includes("Fish"), true);
  assert.equal(fish.answer.includes("not a guarantee"), true);
  assert.equal(fish.answer.includes("608"), false);

  const medical = answerQuestion("Is this safe for my diabetes?", context);
  assert.equal(medical.intent, "medical");
  assert.equal(medical.answer.includes("cannot give medical advice"), true);

  const pay = answerQuestion("Pay now", context);
  assert.equal(pay.answer.includes("no Pay Now button"), true);
  const owed = answerQuestion("What is my outstanding balance?", context);
  assert.equal(owed.answer.includes("150.00"), true);
  assert.equal(owed.answer.includes("Staff secret note"), false);

  const change = answerQuestion("Change my address to another tower", context);
  assert.equal(change.intent, "read-only");
  const howto = answerQuestion("How do I change my address?", context);
  assert.equal(howto.intent, "address");
  assert.equal(howto.answer.includes("Example Tower, Al Safa, Dubai"), true);

  const unknown = answerQuestion("<script>alert(1)</script> what is the weather", context);
  assert.equal(unknown.intent, "unknown");
  assert.equal(unknown.answer.includes("<script"), false);
  assert.equal(unknown.answer.includes("will not guess"), true);
});
