const { WEEKDAYS, addDays, isoWeekday, parseISODate } = require("./subscriptionRules");

const SLOTS = [
  { id: "breakfast", label: "Breakfast" },
  { id: "lunch", label: "Lunch" },
  { id: "dinner", label: "Dinner" },
  { id: "fourth", label: "Fourth meal" },
];

const MENU_PLANS = [
  { id: "fat-loss", label: "Fat Loss" },
  { id: "balanced", label: "Balanced Diet" },
  { id: "lifestyle", label: "Healthy Lifestyle" },
  { id: "muscle-gain", label: "Muscle Gain" },
];

const NUTRITION_STATUSES = ["published", "estimated", "unavailable"];

function mondayOf(iso) {
  const date = parseISODate(iso);
  if (!date) return null;
  return addDays(date, 1 - isoWeekday(date));
}

function weekdayId(iso) {
  const match = WEEKDAYS.find((day) => day.iso === isoWeekday(iso));
  return match ? match.id : "";
}

function slotById(id) {
  return SLOTS.find((slot) => slot.id === id) || null;
}

function planById(id) {
  return MENU_PLANS.find((plan) => plan.id === id) || null;
}

function nutritionFrom(source) {
  const status = NUTRITION_STATUSES.includes(source.nutritionStatus) ? source.nutritionStatus : "unavailable";
  if (status === "unavailable") {
    return { nutritionStatus: status, calories: null, proteinGrams: null, carbohydratesGrams: null, fatsGrams: null };
  }
  const fields = ["calories", "proteinGrams", "carbohydratesGrams", "fatsGrams"];
  const value = {};
  for (const field of fields) {
    if (source[field] == null || source[field] === "") return { error: "Leave a nutrition figure blank only when it is unavailable." };
    const number = Number(source[field]);
    if (!Number.isInteger(number) || number < 0 || number > 5000) {
      return { error: "Nutrition figures must be whole numbers already recorded for the dish." };
    }
    value[field] = number;
  }
  return { nutritionStatus: status, ...value };
}

function imagePath(value) {
  const text = String(value || "").trim().replace(/^\.\//, "");
  if (!text) return "";
  if (text.includes("..") || text.startsWith("/") || text.includes("\\") || /^https?:/i.test(text)) {
    return { error: "Use an image already stored in the site images folder." };
  }
  if (!/^images\/[^/]+\.(png|jpe?g|webp)$/i.test(text)) {
    return { error: "Use an image already stored in the site images folder." };
  }
  return text;
}

function mentionsAllergy(note) {
  return /allerg|gluten|nut|dairy|lactose|shellfish|peanut|sesame|soy|\begg/i.test(String(note || ""));
}

function buildCustomerWeek({ weekStart, subscription, deliveries, pause, assignments }) {
  const start = mondayOf(weekStart);
  if (!start) return { error: "Enter a week that starts on Monday." };
  const days = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const date = addDays(start, offset);
    const delivery = (deliveries || []).find((item) => item.deliveryDate === date || item.date === date);
    const weekday = weekdayId(date);
    const onPause =
      pause &&
      pause.status === "active" &&
      date >= pause.pauseStart &&
      date < pause.resumeOn &&
      (subscription.weekdays || subscription.weekdayIds || []).includes(weekday);
    let kind = "off";
    const activeDelivery = delivery && ["scheduled", "preparing", "ready", "out", "delivered"].includes(delivery.status);
    if (activeDelivery) kind = "delivery";
    else if (delivery && delivery.status === "cancelled") kind = "cancelled";
    else if (onPause) kind = "vacation";
    const slotCount = kind === "delivery" ? Math.max(0, Math.min(4, Number(delivery.mealsPlanned))) : 0;
    const slots = SLOTS.slice(0, slotCount).map((slot) => {
      const rows = (assignments || []).filter((item) => item.serviceDate === date && item.mealSlot === slot.id);
      const custom = rows.find((item) => Number(item.customerId) === Number(subscription.customerId));
      const shared = rows.find((item) => Number(item.customerId) === 0 && item.planCode === subscription.planCode);
      const chosen = custom || shared || null;
      return {
        slot: slot.id,
        label: slot.label,
        custom: Boolean(custom),
        dish: chosen ? chosen.dish : null,
      };
    });
    days.push({ date, weekday, kind, slots });
  }
  return { weekStart: start, days };
}

module.exports = {
  SLOTS,
  MENU_PLANS,
  mondayOf,
  weekdayId,
  slotById,
  planById,
  nutritionFrom,
  imagePath,
  mentionsAllergy,
  buildCustomerWeek,
};
