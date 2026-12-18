const { dubaiDate, parseISODate, addDays, isoWeekday, toCents, centsToAmount, WEEKDAYS, PAYMENT_METHODS } = require("./subscriptionRules");

const DELIVERY_STATUSES = ["scheduled", "pending", "delivered", "skipped", "cancelled"];
const PLAN_STATUSES = ["pending", "active", "paused", "completed", "cancelled"];
const DEDUCTED = new Set(["delivered"]);

function isoDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return `${value.getFullYear()}-${month}-${day}`;
  }
  const text = String(value || "");
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : "";
}

function planDisplayStatus({ status, remainingMeals, upcomingCount }) {
  if (!status) return "";
  if (status === "cancelled") return "cancelled";
  if (status === "completed" || Number(remainingMeals) <= 0) return "completed";
  if (["pending", "active", "paused", "queued"].includes(status) && Number(upcomingCount) === 0) return "expired";
  return status;
}

function money(value, { allowZero = false } = {}) {
  if (allowZero && (value === 0 || value === "0" || value === "0.00")) return 0;
  const cents = toCents(value);
  if (cents == null) return null;
  if (!allowZero && cents <= 0) return null;
  return cents;
}

function buildSchedule({ startDate, weekdays, totalMeals, mealsPerDelivery }) {
  const selected = new Set(weekdays);
  const rows = [];
  let remaining = totalMeals;
  let cursor = startDate;
  let guard = 0;
  while (remaining > 0 && guard < 900) {
    const day = WEEKDAYS.find((item) => item.iso === isoWeekday(cursor));
    if (day && selected.has(day.id)) {
      const meals = Math.min(mealsPerDelivery, remaining);
      rows.push({ deliveryDate: cursor, mealsPlanned: meals, status: "scheduled" });
      remaining -= meals;
    }
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return rows;
}

function counts(deliveries, totalMeals) {
  const list = deliveries || [];
  const deliveredMeals = list.reduce((sum, row) => sum + (DEDUCTED.has(row.status) ? Number(row.mealsDelivered ?? row.mealsPlanned) : 0), 0);
  const completedDays = list.filter((row) => DEDUCTED.has(row.status)).length;
  const upcoming = list.filter((row) => row.status === "scheduled" || row.status === "pending");
  const remainingMeals = Math.max(0, Number(totalMeals) - deliveredMeals);
  return {
    purchasedMeals: Number(totalMeals),
    deliveredMeals,
    remainingMeals,
    purchasedDays: list.filter((row) => row.status !== "cancelled").length,
    completedDays,
    remainingDays: upcoming.length,
    upcoming,
    completionDate: list.length ? list[list.length - 1].deliveryDate : null,
  };
}

function paymentSummary({ originalCents, discountCents, payments }) {
  const original = Number(originalCents) || 0;
  const discount = Number(discountCents) || 0;
  const finalCents = Math.max(0, original - discount);
  const paidCents = (payments || []).reduce((sum, row) => sum + (Number(row.amountCents) || 0), 0);
  const outstanding = Math.max(0, finalCents - paidCents);
  let status = "pending";
  let statusLabel = "Unpaid";
  if (paidCents <= 0) {
    status = "pending";
    statusLabel = "Unpaid";
  } else if (paidCents < finalCents) {
    status = "partial";
    statusLabel = "Partially Paid";
  } else {
    status = "paid";
    statusLabel = "Paid";
  }
  return {
    originalCents: original,
    discountCents: discount,
    finalCents,
    paidCents,
    outstandingCents: outstanding,
    status,
    statusLabel,
    original: centsToAmount(original),
    discount: centsToAmount(discount),
    finalPrice: centsToAmount(finalCents),
    paid: centsToAmount(paidCents),
    outstanding: centsToAmount(outstanding),
  };
}

function deliveryChange(current, nextStatus, reason) {
  if (!DELIVERY_STATUSES.includes(nextStatus)) return { error: "Choose scheduled, pending, delivered, skipped, or cancelled." };
  if (!current) return { error: "Delivery not found." };
  if (current.status === nextStatus) return { error: "That delivery is already recorded this way." };
  const needsReason = nextStatus === "skipped" || nextStatus === "cancelled" || current.status === "delivered";
  if (needsReason && String(reason || "").trim().length < 3) {
    return { error: "Enter a reason of at least 3 characters before changing this delivery." };
  }
  const wasDeducted = DEDUCTED.has(current.status);
  const willDeduct = DEDUCTED.has(nextStatus);
  const previousMeals = wasDeducted ? Number(current.mealsDelivered || current.mealsPlanned) : 0;
  const nextMeals = willDeduct ? Number(current.mealsPlanned) : 0;
  return {
    delta: nextMeals - previousMeals,
    mealsDelivered: nextMeals,
    reason: String(reason || "").trim(),
  };
}

function shiftForPause(deliveries, pauseStart, resumeOn, weekdays) {
  const selected = new Set(weekdays);
  const kept = [];
  const waiting = [];
  deliveries.forEach((row) => {
    if (row.status === "delivered" || row.status === "skipped" || row.status === "cancelled") {
      kept.push(row);
      return;
    }
    if (row.deliveryDate >= pauseStart && row.deliveryDate < resumeOn) waiting.push(row);
    else if (row.deliveryDate >= resumeOn) waiting.push(row);
    else kept.push(row);
  });
  const used = new Set(kept.map((row) => row.deliveryDate));
  let cursor = resumeOn;
  const moved = [];
  waiting
    .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate))
    .forEach((row) => {
      let guard = 0;
      while (guard < 900) {
        const day = WEEKDAYS.find((item) => item.iso === isoWeekday(cursor));
        if (day && selected.has(day.id) && !used.has(cursor)) break;
        cursor = addDays(cursor, 1);
        guard += 1;
      }
      const next = { ...row, deliveryDate: cursor, status: "scheduled" };
      used.add(cursor);
      moved.push(next);
      cursor = addDays(cursor, 1);
    });
  return kept.concat(moved).sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
}

function planInput(body, today) {
  const source = body || {};
  const planName = String(source.planName || source.planCode || "").trim();
  if (planName.length < 2 || planName.length > 40) return { error: "Enter a plan type, from 2 to 40 characters." };
  const mealsPerDelivery = Number(source.mealsPerDelivery);
  if (!Number.isInteger(mealsPerDelivery) || mealsPerDelivery < 1 || mealsPerDelivery > 6) {
    return { error: "Enter 1 to 6 meals per delivery day." };
  }
  const totalMeals = Number(source.totalMeals);
  if (!Number.isInteger(totalMeals) || totalMeals < 1 || totalMeals > 2000) {
    return { error: "Enter the purchased meals, from 1 to 2000." };
  }
  const weekdays = (Array.isArray(source.weekdays) ? source.weekdays : String(source.weekdays || "").split(","))
    .map((item) => String(item || "").trim().toLowerCase())
    .filter((item, index, list) => WEEKDAYS.some((day) => day.id === item) && list.indexOf(item) === index);
  if (!weekdays.length) return { error: "Select at least one delivery weekday." };
  const startDate = parseISODate(source.startDate);
  if (!startDate) return { error: "Enter the starting date." };
  const current = parseISODate(today) || dubaiDate();
  if (startDate < "2024-01-01" || startDate > addDays(current, 366)) {
    return { error: "The start date must be from 1 January 2024 through one year ahead." };
  }
  const original = money(source.originalPrice, { allowZero: false });
  if (original == null) return { error: "Enter the original package price in AED." };
  const discount = money(source.discount == null || source.discount === "" ? 0 : source.discount, { allowZero: true });
  if (discount == null || discount > original) return { error: "The discount cannot be more than the original price." };
  const schedule = buildSchedule({ startDate, weekdays, totalMeals, mealsPerDelivery });
  if (!schedule.length || schedule.reduce((sum, row) => sum + row.mealsPlanned, 0) !== totalMeals) {
    return { error: "The delivery days could not be scheduled." };
  }
  return {
    value: {
      planName,
      mealsPerDelivery,
      totalMeals,
      weekdays,
      startDate,
      originalCents: original,
      discountCents: discount,
      finalCents: original - discount,
      deliveryTime: String(source.deliveryTime || "").trim().slice(0, 40),
      staffNotes: String(source.staffNotes || "").trim().slice(0, 500),
      address: String(source.address || "").trim().slice(0, 300),
      schedule,
      completionDate: schedule[schedule.length - 1].deliveryDate,
      purchasedDays: schedule.length,
    },
  };
}

module.exports = {
  DELIVERY_STATUSES,
  PLAN_STATUSES,
  PAYMENT_METHODS,
  WEEKDAYS,
  dubaiDate,
  isoDate,
  centsToAmount,
  buildSchedule,
  counts,
  paymentSummary,
  deliveryChange,
  shiftForPause,
  planInput,
  planDisplayStatus,
};
