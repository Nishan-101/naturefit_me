const { httpError } = require("../config/session");
const rules = require("./subscriptionRules");
const assistantRules = require("./assistantRules");

const CONTACT = {
  label: "WhatsApp Nature Fit",
  phone: "+971 50 248 3083",
  href: "https://wa.me/971502483083",
};

function publicSubscription(subscription) {
  if (!subscription) return null;
  return {
    planName: subscription.planName,
    status: subscription.status,
    weekdays: subscription.weekdays || [],
    mealsPerDelivery: subscription.mealsPerDelivery,
    purchasedMeals: subscription.purchasedMeals,
    deliveredMeals: subscription.deliveredMeals,
    remainingMeals: subscription.remainingMeals,
    startDate: subscription.startDate,
    completionDate: subscription.completionDate,
    priceAed: subscription.priceAed,
    address: subscription.address || "",
    deadline: subscription.deadline || "",
    pause: subscription.pause || null,
    pendingAddress: subscription.pendingAddress ? { status: subscription.pendingAddress.status } : null,
    upcoming: subscription.upcoming || [],
    history: subscription.history || [],
    payments: (subscription.payments || []).map((payment) => ({
      paidOn: payment.paidOn,
      amountAed: payment.amountAed,
      method: payment.method,
      methodLabel: payment.methodLabel,
    })),
  };
}

function createAssistantService(deps) {
  const today = deps.today || (() => rules.dubaiDate());
  return {
    async answer(customerId, question) {
      const parsed = assistantRules.questionInput(question);
      if (parsed.error) throw httpError(400, parsed.error);
      const id = Number(customerId);
      if (!Number.isInteger(id) || id <= 0) throw httpError(401, "Sign in to see your meal plan.");
      const subscription = await deps.plans.customerPlan(id);
      let menu = null;
      try {
        menu = await deps.menus.customerMenu(id, "");
      } catch (error) {
        menu = null;
      }
      const renewal = await deps.renewals.customerState(id, subscription);
      const answer = assistantRules.answerQuestion(parsed.value, {
        subscription: publicSubscription(subscription),
        menu,
        renewal,
        today: today(),
      });
      return { ...answer, contact: CONTACT };
    },
  };
}

module.exports = { createAssistantService, CONTACT };
