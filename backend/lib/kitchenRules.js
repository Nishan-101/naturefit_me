const { SLOTS, MENU_PLANS, needsAllergenReview } = require("./menuRules");

const PREP_STATUSES = ["scheduled", "preparing", "ready", "out"];
const STATUS_LABELS = {
  scheduled: "Scheduled",
  preparing: "Preparing",
  ready: "Ready for dispatch",
  out: "Out for delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

function statusLabel(status) {
  return STATUS_LABELS[status] || status;
}

function planLabel(planCode) {
  const plan = MENU_PLANS.find((item) => item.id === planCode);
  return plan ? plan.label : planCode;
}

function exclusionReason(row, date) {
  const delivery = row.delivery;
  if (!delivery) return "No delivery";
  if (delivery.status === "cancelled") return "Cancelled";
  if (delivery.status === "delivered") return "Already confirmed";
  if (!PREP_STATUSES.includes(delivery.status)) return "Not in preparation";
  const pause = row.pause;
  if (pause && pause.status === "active" && date >= pause.pauseStart && date < pause.resumeOn) return "Vacation";
  return "";
}

function chosenDish(row, slotId, assignments) {
  const matches = (assignments || []).filter((item) => item.serviceDate === row.delivery.deliveryDate && item.mealSlot === slotId);
  const custom = matches.find((item) => Number(item.customerId) === Number(row.customerId));
  const shared = matches.find((item) => Number(item.customerId) === 0 && item.planCode === row.planCode);
  return { custom: Boolean(custom), assignment: custom || shared || null };
}

function recordedAllergy(row) {
  const names = (row.allergies || []).filter((item) => item && item !== "No known food allergies");
  const extra = [row.allergyOther, row.diet, row.dietOther, row.dislikes].map((item) => String(item || "").trim()).filter(Boolean);
  return names.concat(extra);
}

function buildKitchenSheet({ date, rows, assignments, requests }) {
  const included = [];
  const excluded = [];
  (rows || []).forEach((row) => {
    const reason = exclusionReason(row, date);
    if (reason) {
      excluded.push({ customerId: row.customerId, customerName: row.customerName, reason });
      return;
    }
    const slotCount = Math.max(0, Math.min(4, Number(row.delivery.mealsPlanned)));
    const dayRequests = (requests || []).filter(
      (item) => Number(item.customerId) === Number(row.customerId) && item.serviceDate === date
    );
    const slots = SLOTS.slice(0, slotCount).map((slot) => {
      const chosen = chosenDish(row, slot.id, assignments);
      const dish = chosen.assignment ? chosen.assignment.dish : null;
      const approved = dayRequests.find((item) => item.mealSlot === slot.id && item.status === "approved");
      return {
        slot: slot.id,
        label: slot.label,
        custom: chosen.custom,
        dishId: dish ? dish.id : null,
        dishName: dish ? dish.name : "",
        allergens: dish ? dish.allergens || "" : "",
        missing: !dish,
        preferenceNote: approved ? approved.note : "",
      };
    });
    included.push({
      customerId: row.customerId,
      customerName: row.customerName,
      subscriptionId: row.subscriptionId,
      deliveryId: row.delivery.id,
      planCode: row.planCode,
      planName: planLabel(row.planCode),
      mealsPlanned: slotCount,
      status: row.delivery.status,
      statusLabel: statusLabel(row.delivery.status),
      note: row.delivery.note || "",
      slots,
      dietNotes: recordedAllergy(row),
      unresolvedAllergy: needsAllergenReview({
        requests: dayRequests,
        recorded: recordedAllergy(row).join(" "),
        dishLabels: slots.map((slot) => slot.allergens),
      }),
    });
  });

  const byDish = [];
  const byPlan = [];
  const bySlot = SLOTS.map((slot) => ({ slot: slot.id, label: slot.label, meals: 0, assigned: 0, missing: 0 }));
  const customisations = [];
  const missing = [];
  const alerts = [];
  const preferences = [];

  included.forEach((row) => {
    let plan = byPlan.find((item) => item.planCode === row.planCode);
    if (!plan) {
      plan = { planCode: row.planCode, planName: row.planName, customers: 0, meals: 0 };
      byPlan.push(plan);
    }
    plan.customers += 1;
    plan.meals += row.mealsPlanned;
    if (row.unresolvedAllergy) {
      alerts.push({
        customerName: row.customerName,
        kind: "allergy-request",
        text: "An allergy-related request is still waiting for staff review. The assigned dish has not been changed.",
      });
    }
    if (row.dietNotes.length) {
      alerts.push({
        customerName: row.customerName,
        kind: "recorded-diet",
        text: "Recorded for staff review: " + row.dietNotes.join(", ") + ". This is not a promise that a meal is free of an allergen.",
      });
    }
    row.slots.forEach((slot) => {
      const group = bySlot.find((item) => item.slot === slot.slot);
      group.meals += 1;
      if (slot.missing) {
        group.missing += 1;
        missing.push({ customerName: row.customerName, slot: slot.label, planName: row.planName });
      } else {
        group.assigned += 1;
        const key = String(slot.dishId);
        let dish = byDish.find((item) => item.dishId === key);
        if (!dish) {
          dish = { dishId: key, name: slot.dishName, quantity: 0 };
          byDish.push(dish);
        }
        dish.quantity += 1;
        if (slot.allergens) {
          alerts.push({
            customerName: row.customerName,
            kind: "dish-allergen",
            text: slot.label + " " + slot.dishName + " has a recorded allergen note: " + slot.allergens + ". This is not a safety guarantee.",
          });
        }
      }
      if (slot.custom && slot.dishName) {
        customisations.push({ customerName: row.customerName, slot: slot.label, dishName: slot.dishName, planName: row.planName });
      }
      if (slot.preferenceNote) {
        preferences.push({
          customerName: row.customerName,
          slot: slot.label,
          note: slot.preferenceNote,
          dishName: slot.dishName || "No dish assigned",
        });
      }
    });
  });

  return {
    date,
    customers: included.length,
    meals: included.reduce((sum, row) => sum + row.mealsPlanned, 0),
    byDish,
    byPlan,
    bySlot: bySlot.filter((item) => item.meals > 0),
    customisations,
    missing,
    alerts,
    preferences,
    excluded,
    rows: included,
  };
}

function buildDeliveryList({ date, area, status, rows, assignments, history, requests }) {
  const wantedArea = String(area || "").trim().toLowerCase();
  const wantedStatus = String(status || "").trim();
  const deliveries = [];
  (rows || []).forEach((row) => {
    if (!row.delivery) return;
    if (wantedStatus && row.delivery.status !== wantedStatus) return;
    const address = row.address || "";
    if (wantedArea && !address.toLowerCase().includes(wantedArea)) return;
    const slotCount = Math.max(0, Math.min(4, Number(row.delivery.mealsPlanned)));
    const onVacation = row.pause && row.pause.status === "active" && date >= row.pause.pauseStart && date < row.pause.resumeOn;
    const slots = SLOTS.slice(0, slotCount).map((slot) => {
      const chosen = chosenDish(row, slot.id, assignments);
      const dish = chosen.assignment ? chosen.assignment.dish : null;
      return { slot: slot.label, dishName: dish ? dish.name : "", missing: !dish, custom: chosen.custom };
    });
    const events = (history || []).filter(
      (item) => Number(item.subscriptionId) === Number(row.subscriptionId) && Number(item.detail && item.detail.deliveryId) === Number(row.delivery.id)
    );
    const dayRequests = (requests || []).filter(
      (item) => Number(item.customerId) === Number(row.customerId) && item.serviceDate === date
    );
    const unresolvedAllergy = needsAllergenReview({
      requests: dayRequests,
      recorded: recordedAllergy(row).join(" "),
      dishLabels: slots.map((slot) => {
        const chosen = chosenDish(row, SLOTS.find((item) => item.label === slot.slot)?.id, assignments);
        return chosen.assignment && chosen.assignment.dish ? chosen.assignment.dish.allergens || "" : "";
      }),
    });
    deliveries.push({
      subscriptionId: row.subscriptionId,
      deliveryId: row.delivery.id,
      customerId: row.customerId,
      customerName: row.customerName,
      phone: row.phone || "",
      address,
      instructions: row.instructions || "",
      mapLink: safeMapLink(row.mapLink),
      mealsPlanned: slotCount,
      dishes: slots,
      status: row.delivery.status,
      statusLabel: statusLabel(row.delivery.status),
      note: row.delivery.note || "",
      onVacation: Boolean(onVacation),
      unresolvedAllergy,
      history: events.map((item) => ({
        action: item.action,
        status: item.detail && item.detail.to ? statusLabel(item.detail.to) : "",
        at: item.createdAt || "",
      })),
    });
  });
  return { date, area: wantedArea, status: wantedStatus, deliveries };
}

function safeMapLink(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  try {
    const url = new URL(text);
    if (url.protocol !== "https:") return "";
    return text;
  } catch {
    return "";
  }
}

function csvCell(value) {
  const text = String(value == null ? "" : value);
  const guarded = /^[=+\-@]/.test(text) ? "'" + text : text;
  return '"' + guarded.replace(/"/g, '""') + '"';
}

function toCsv(header, records) {
  const lines = [header.map(csvCell).join(",")];
  records.forEach((record) => lines.push(header.map((key) => csvCell(record[key])).join(",")));
  return lines.join("\r\n") + "\r\n";
}

function kitchenCsv(sheet) {
  const records = [];
  (sheet.rows || []).forEach((row) => {
    row.slots.forEach((slot) => {
      records.push({
        date: sheet.date,
        customer: row.customerName,
        plan: row.planName,
        slot: slot.label,
        dish: slot.missing ? "Missing dish" : slot.dishName,
        custom: slot.custom ? "yes" : "no",
        allergen_review: row.unresolvedAllergy ? "needs staff review" : "",
        missing: slot.missing ? "yes" : "no",
      });
    });
  });
  return toCsv(["date", "customer", "plan", "slot", "dish", "custom", "allergen_review", "missing"], records);
}

function deliveryCsv(list) {
  const records = (list.deliveries || []).map((row) => ({
    date: list.date,
    customer: row.customerName,
    phone: row.phone,
    address: row.address,
    instructions: row.instructions,
    map_link: row.mapLink,
    meals: row.mealsPlanned,
    dishes: row.dishes.map((slot) => slot.label + ": " + (slot.dishName || "Missing dish")).join(" | "),
    status: row.statusLabel,
    note: row.note,
  }));
  return toCsv(["date", "customer", "phone", "address", "instructions", "map_link", "meals", "dishes", "status", "note"], records);
}

module.exports = {
  PREP_STATUSES,
  STATUS_LABELS,
  statusLabel,
  buildKitchenSheet,
  buildDeliveryList,
  kitchenCsv,
  deliveryCsv,
  safeMapLink,
};
