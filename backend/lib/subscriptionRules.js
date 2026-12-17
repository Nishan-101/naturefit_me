const PLANS = [
  { id: "fat-loss", label: "Fat Loss" },
  { id: "balanced", label: "Balanced Diet" },
  { id: "lifestyle", label: "Healthy Lifestyle" },
  { id: "muscle-gain", label: "Muscle Gain" },
];

const WEEKDAYS = [
  { id: "mon", label: "Monday", iso: 1 },
  { id: "tue", label: "Tuesday", iso: 2 },
  { id: "wed", label: "Wednesday", iso: 3 },
  { id: "thu", label: "Thursday", iso: 4 },
  { id: "fri", label: "Friday", iso: 5 },
  { id: "sat", label: "Saturday", iso: 6 },
  { id: "sun", label: "Sunday", iso: 7 },
];

const PAYMENT_METHODS = [
  { id: "cash", label: "Cash" },
  { id: "bank-transfer", label: "Bank transfer" },
  { id: "card-in-person", label: "Card in person" },
  { id: "other", label: "Other" },
];

const PAYMENT_STATUSES = [
  { id: "pending", label: "Pending" },
  { id: "partial", label: "Partially paid" },
  { id: "paid", label: "Fully paid" },
];

function dubaiDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dubai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function parseISODate(value) {
  const text = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const [year, month, day] = text.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return text;
}

function addDays(iso, days) {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

function isoWeekday(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  const javascriptDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return javascriptDay === 0 ? 7 : javascriptDay;
}

function weekdayByIso(isoNumber) {
  return WEEKDAYS.find((day) => day.iso === isoNumber);
}

function toCents(value) {
  const text = String(value == null ? "" : value).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  const cents = Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > 10000000) return null;
  return cents;
}

function centsToAmount(cents) {
  const abs = Math.abs(Number(cents) || 0);
  return `${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

function labelFor(list, id) {
  const found = list.find((item) => item.id === id);
  return found ? found.label : id;
}

function normalizeWeekdays(value) {
  const source = Array.isArray(value) ? value : String(value || "").split(",");
  const ids = [];
  source.forEach((item) => {
    const id = String(item || "").trim().toLowerCase();
    if (!id) return;
    if (!WEEKDAYS.some((day) => day.id === id)) return;
    if (!ids.includes(id)) ids.push(id);
  });
  return ids;
}

function planInput(body, today) {
  const source = body || {};
  const plan = PLANS.find((item) => item.id === source.planCode);
  if (!plan) return { error: "Choose Fat Loss, Balanced Diet, Healthy Lifestyle, or Muscle Gain." };
  const mealsPerDelivery = Number(source.mealsPerDelivery);
  if (!Number.isInteger(mealsPerDelivery) || mealsPerDelivery < 1 || mealsPerDelivery > 4) {
    return { error: "Choose 1, 2, 3, or 4 meals per delivery day." };
  }
  const deliveryDayCount = Number(source.deliveryDayCount);
  if (!Number.isInteger(deliveryDayCount) || deliveryDayCount < 1 || deliveryDayCount > 366) {
    return { error: "Enter the number of delivery days, from 1 to 366." };
  }
  const weekdays = normalizeWeekdays(source.weekdays);
  if (!weekdays.length) return { error: "Select at least one delivery weekday." };
  const startDate = parseISODate(source.startDate);
  if (!startDate) return { error: "Enter the subscription start date." };
  const current = parseISODate(today) || dubaiDate();
  if (startDate < "2024-01-01" || startDate > addDays(current, 366)) {
    return { error: "The start date must be from 1 January 2024 through one year ahead." };
  }
  const maxMeals = deliveryDayCount * mealsPerDelivery;
  const minMeals = (deliveryDayCount - 1) * mealsPerDelivery + 1;
  const rawTotal = source.totalMeals == null || source.totalMeals === "" ? maxMeals : Number(source.totalMeals);
  if (!Number.isInteger(rawTotal) || rawTotal < minMeals || rawTotal > maxMeals) {
    return {
      error: `The meal total must be from ${minMeals} to ${maxMeals} so every delivery day is used and the last day can be shorter.`,
    };
  }
  const priceCents = toCents(source.priceAed);
  if (priceCents == null) return { error: "Enter the agreed price in AED." };
  let schedule;
  try {
    schedule = buildSchedule({
      startDate,
      weekdays,
      deliveryDayCount,
      mealsPerDelivery,
      totalMeals: rawTotal,
    });
  } catch (error) {
    return { error: error.message };
  }
  return {
    value: {
      planCode: plan.id,
      mealsPerDelivery,
      deliveryDayCount,
      totalMeals: rawTotal,
      weekdays,
      startDate,
      completionDate: schedule.completionDate,
      deliveries: schedule.deliveries,
      priceCents,
    },
  };
}

function paymentInput(body, today) {
  const source = body || {};
  const amountCents = toCents(source.amountAed);
  if (amountCents == null) return { error: "Enter the payment amount in AED." };
  const paidOn = parseISODate(source.paidOn);
  if (!paidOn) return { error: "Enter the payment date." };
  const current = parseISODate(today) || dubaiDate();
  if (paidOn < "2024-01-01" || paidOn > current) return { error: "The payment date cannot be in the future." };
  const method = PAYMENT_METHODS.find((item) => item.id === source.method);
  if (!method) return { error: "Choose how this payment was received." };
  const status = PAYMENT_STATUSES.find((item) => item.id === source.status);
  if (!status) return { error: "Set the payment status to pending, partially paid, or fully paid." };
  const reference = String(source.reference || "").trim().slice(0, 80);
  const notes = String(source.notes || "").trim().slice(0, 500);
  return { value: { amountCents, paidOn, method: method.id, status: status.id, reference, notes } };
}

function statusForTotal(totalCents, priceCents, requested) {
  const actual = totalCents <= 0 ? "pending" : totalCents >= priceCents ? "paid" : "partial";
  if (requested !== actual) {
    return {
      error:
        actual === "paid"
          ? "The recorded payments cover the price, so the status is fully paid."
          : actual === "partial"
            ? "The recorded payments do not cover the price yet, so the status is partially paid."
            : "There is no payment yet, so the status stays pending.",
    };
  }
  return { value: actual };
}

function buildSchedule({ startDate, weekdays, deliveryDayCount, mealsPerDelivery, totalMeals }) {
  const wanted = new Set(weekdays);
  const dates = [];
  let cursor = startDate;
  for (let step = 0; dates.length < deliveryDayCount && step < 800; step += 1) {
    const day = weekdayByIso(isoWeekday(cursor));
    if (day && wanted.has(day.id)) dates.push(cursor);
    cursor = addDays(cursor, 1);
  }
  if (dates.length !== deliveryDayCount) {
    throw new Error("Those weekdays do not produce enough delivery dates.");
  }
  let remaining = totalMeals;
  const deliveries = dates.map((date) => {
    const meals = Math.min(mealsPerDelivery, remaining);
    remaining -= meals;
    return { deliveryDate: date, mealsPlanned: meals };
  });
  if (remaining !== 0 || deliveries.some((item) => item.mealsPlanned < 1)) {
    throw new Error("The meal total does not fill the selected delivery days.");
  }
  return { deliveries, completionDate: deliveries[deliveries.length - 1].deliveryDate };
}

function dubaiParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dubai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const read = (type) => parts.find((part) => part.type === type).value;
  const hour = Number(read("hour"));
  return {
    date: `${read("year")}-${read("month")}-${read("day")}`,
    minutes: (hour === 24 ? 0 : hour) * 60 + Number(read("minute")),
  };
}

function deadlineMinutes(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(String(value || "").trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function isBeforeCutoff(now, deliveryDate, deadline) {
  const minutes = deadlineMinutes(deadline);
  const date = parseISODate(deliveryDate);
  if (minutes == null || !date) return false;
  const parts = dubaiParts(now);
  const cutoffDate = addDays(date, -1);
  if (parts.date < cutoffDate) return true;
  if (parts.date > cutoffDate) return false;
  return parts.minutes < minutes;
}

function earliestOpenDate(now, deadline, today) {
  let cursor = parseISODate(today) || dubaiDate(now);
  for (let step = 0; step < 5; step += 1) {
    if (isBeforeCutoff(now, cursor, deadline)) return cursor;
    cursor = addDays(cursor, 1);
  }
  return cursor;
}

function pauseWindow(body, today) {
  const source = body || {};
  const pauseStart = parseISODate(source.pauseStart);
  const resumeOn = parseISODate(source.resumeOn);
  if (!pauseStart || !resumeOn) return { error: "Enter the pause start and the resume date." };
  if (pauseStart < today) return { error: "The pause cannot start in the past." };
  if (resumeOn <= pauseStart) return { error: "The resume date must be after the pause start." };
  if (resumeOn > addDays(pauseStart, 366)) return { error: "A pause can cover at most 366 days." };
  return { value: { pauseStart, resumeOn } };
}

function pauseIsLate(deliveries, window, now, deadline) {
  return deliveries.some(
    (item) =>
      item.status === "scheduled" &&
      item.deliveryDate >= window.pauseStart &&
      item.deliveryDate < window.resumeOn &&
      !isBeforeCutoff(now, item.deliveryDate, deadline)
  );
}

function mapLinkInput(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  if (text.length > 500) return { error: "The map link is too long." };
  let url;
  try {
    url = new URL(text);
  } catch {
    return { error: "Paste a full map link, starting with https://." };
  }
  if (url.protocol !== "https:") return { error: "Paste a full map link, starting with https://." };
  return text;
}

function addressInput(body) {
  const address = String((body && body.address) || "").replace(/\s+/g, " ").trim();
  if (address.length < 8 || address.length > 300) return { error: "Enter the delivery address, from 8 to 300 characters." };
  const instructions = String((body && body.instructions) || "").trim().slice(0, 500);
  const mapLink = mapLinkInput(body && body.mapLink);
  if (mapLink && mapLink.error) return mapLink;
  return { value: { address, instructions, mapLink: mapLink || "" } };
}

function placeMeals(queue, startDate, weekdays, occupied) {
  const wanted = new Set(weekdays);
  const pending = queue.slice();
  const added = [];
  let cursor = startDate;
  for (let guard = 0; pending.length && guard < 900; guard += 1) {
    const day = weekdayByIso(isoWeekday(cursor));
    if (day && wanted.has(day.id) && !occupied.has(cursor)) {
      added.push({ deliveryDate: cursor, mealsPlanned: pending.shift(), status: "scheduled", mealsDelivered: 0 });
      occupied.add(cursor);
    }
    cursor = addDays(cursor, 1);
  }
  if (pending.length) return { error: "Those weekdays do not leave enough dates for the unused meals." };
  return { added };
}

function completionFrom(rows) {
  const dates = rows.map((item) => item.deliveryDate).filter(Boolean).sort();
  return dates.length ? dates[dates.length - 1] : "";
}

function mealTotal(rows) {
  return rows.reduce((sum, item) => sum + Number(item.mealsPlanned || 0), 0);
}

function rescheduleAroundPause({ deliveries, weekdays, pauseStart, resumeOn }) {
  const kept = [];
  const queue = [];
  const movedFrom = [];
  deliveries.forEach((delivery) => {
    const inside = delivery.deliveryDate >= pauseStart && delivery.deliveryDate < resumeOn;
    if (delivery.status !== "scheduled" || !inside) {
      kept.push(delivery);
      return;
    }
    queue.push(delivery.mealsPlanned);
    movedFrom.push({ id: delivery.id, date: delivery.deliveryDate, mealsPlanned: delivery.mealsPlanned });
  });
  if (!queue.length) return { error: "That pause does not include any unused deliveries." };
  const occupied = new Set(kept.map((item) => item.deliveryDate));
  const placed = placeMeals(queue, resumeOn, weekdays, occupied);
  if (placed.error) return placed;
  const mealsBefore = mealTotal(deliveries);
  const mealsAfter = mealTotal(kept) + mealTotal(placed.added);
  if (mealsBefore !== mealsAfter) return { error: "Pause rescheduling would change the meal total." };
  return {
    movedFrom,
    added: placed.added,
    completionDate: completionFrom(kept.concat(placed.added)),
    mealsMoved: mealTotal(movedFrom),
  };
}

function pullPauseForward({ deliveries, weekdays, moved, resumeOn }) {
  const movedDates = new Set((moved || []).map((item) => item.date));
  const kept = [];
  const remove = [];
  const queue = [];
  deliveries.forEach((delivery) => {
    if (delivery.status === "scheduled" && movedDates.has(delivery.deliveryDate)) {
      remove.push(delivery);
      queue.push(delivery.mealsPlanned);
      return;
    }
    kept.push(delivery);
  });
  if (!queue.length) return { error: "There are no unused paused meals to bring forward." };
  const occupied = new Set(kept.map((item) => item.deliveryDate));
  const placed = placeMeals(queue, resumeOn, weekdays, occupied);
  if (placed.error) return placed;
  const mealsBefore = mealTotal(deliveries);
  const mealsAfter = mealTotal(kept) + mealTotal(placed.added);
  if (mealsBefore !== mealsAfter) return { error: "Resuming would change the meal total." };
  return {
    remove,
    added: placed.added,
    completionDate: completionFrom(kept.concat(placed.added)),
    moved: placed.added.map((item) => ({ date: item.deliveryDate, mealsPlanned: item.mealsPlanned })),
  };
}

module.exports = {
  PLANS,
  WEEKDAYS,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  dubaiDate,
  dubaiParts,
  parseISODate,
  addDays,
  isoWeekday,
  toCents,
  centsToAmount,
  labelFor,
  normalizeWeekdays,
  planInput,
  paymentInput,
  statusForTotal,
  buildSchedule,
  deadlineMinutes,
  isBeforeCutoff,
  earliestOpenDate,
  pauseWindow,
  pauseIsLate,
  addressInput,
  rescheduleAroundPause,
  pullPauseForward,
};
