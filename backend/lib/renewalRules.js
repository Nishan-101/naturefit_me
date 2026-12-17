const rules = require("./subscriptionRules");

const OPEN_REQUEST = ["pending", "contacted", "awaiting_payment", "confirmed"];
const REQUEST_LABELS = {
  pending: "Pending",
  contacted: "Contacted",
  awaiting_payment: "Awaiting payment",
  confirmed: "Confirmed",
  withdrawn: "Withdrawn",
  cancelled: "Cancelled",
  activated: "Activated",
};

function requestLabel(status) {
  return REQUEST_LABELS[status] || status;
}

function daysBetween(start, end) {
  const [startYear, startMonth, startDay] = start.split("-").map(Number);
  const [endYear, endMonth, endDay] = end.split("-").map(Number);
  return Math.round((Date.UTC(endYear, endMonth - 1, endDay) - Date.UTC(startYear, startMonth - 1, startDay)) / 86400000);
}

function laterDate(left, right) {
  return left > right ? left : right;
}

function renewalRequestInput(body) {
  const source = body || {};
  const plan = rules.PLANS.find((item) => item.id === source.planCode);
  if (!plan) return { error: "Choose Fat Loss, Balanced Diet, Healthy Lifestyle, or Muscle Gain." };
  const mealsPerDelivery = Number(source.mealsPerDelivery);
  if (!Number.isInteger(mealsPerDelivery) || mealsPerDelivery < 1 || mealsPerDelivery > 4) {
    return { error: "Choose 1, 2, 3, or 4 meals per delivery day." };
  }
  const deliveryDayCount = Number(source.deliveryDayCount);
  if (!Number.isInteger(deliveryDayCount) || deliveryDayCount < 1 || deliveryDayCount > 366) {
    return { error: "Enter the number of delivery days, from 1 to 366." };
  }
  const weekdays = rules.normalizeWeekdays(source.weekdays);
  if (!weekdays.length) return { error: "Select at least one delivery weekday." };
  const notes = String(source.notes || "").trim().slice(0, 500);
  return {
    value: {
      planCode: plan.id,
      mealsPerDelivery,
      deliveryDayCount,
      totalMeals: deliveryDayCount * mealsPerDelivery,
      weekdays,
      notes,
    },
  };
}

function reminderSettingsInput(body) {
  const remainingMeals = Number(body && body.remainingMeals);
  const completionDays = Number(body && body.completionDays);
  if (!Number.isInteger(remainingMeals) || remainingMeals < 1 || remainingMeals > 30) {
    return { error: "Enter a reminder threshold from 1 to 30 remaining meals." };
  }
  if (!Number.isInteger(completionDays) || completionDays < 1 || completionDays > 60) {
    return { error: "Enter an expected-completion window from 1 to 60 days." };
  }
  return { value: { remainingMeals, completionDays } };
}

function queuedSchedule(request, startDate) {
  try {
    const schedule = rules.buildSchedule({
      startDate,
      weekdays: request.weekdays,
      deliveryDayCount: request.deliveryDayCount,
      mealsPerDelivery: request.mealsPerDelivery,
      totalMeals: request.totalMeals || request.deliveryDayCount * request.mealsPerDelivery,
    });
    return { value: schedule };
  } catch (error) {
    return { error: error.message };
  }
}

function deliveryDates(deliveries) {
  return new Set((deliveries || []).filter((item) => item.status !== "cancelled").map((item) => item.deliveryDate || item.date));
}

function schedulesOverlap(left, right) {
  const dates = deliveryDates(right);
  return (left || []).some((item) => item.status !== "cancelled" && dates.has(item.deliveryDate || item.date));
}

function customerReminders({ subscription, today, remainingMeals, completionDays }) {
  if (!subscription || !today) return [];
  const reminders = [];
  const remaining = Number(subscription.remainingMeals);
  if (subscription.status === "active" && remaining <= remainingMeals) {
    reminders.push({
      kind: "low_balance",
      message: `${remaining} meals are left on this plan. Nature Fit will contact you about the next plan. Pricing and payment stay with the team. This page does not take payment.`,
    });
  }
  if (subscription.status === "completed" || remaining === 0) {
    reminders.push({
      kind: "completion",
      message: "This meal plan is complete. Nature Fit will contact you directly about pricing and payment for another plan. This page does not start a new plan.",
    });
  } else if (subscription.completionDate) {
    const days = daysBetween(today, subscription.completionDate);
    if (days >= 0 && days <= completionDays) {
      reminders.push({
        kind: "expected_completion",
        message: `This plan is expected to finish on ${subscription.completionDate}. Nature Fit will contact you directly. This page does not take payment.`,
      });
    }
  }
  return reminders;
}

module.exports = {
  OPEN_REQUEST,
  requestLabel,
  daysBetween,
  laterDate,
  renewalRequestInput,
  reminderSettingsInput,
  queuedSchedule,
  schedulesOverlap,
  customerReminders,
};
