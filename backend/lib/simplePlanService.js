const { httpError } = require("../config/session");
const { normalizePhone } = require("./phone");
const { hashPassword, passwordError } = require("./password");
const portal = require("../models/portalModel");
const store = require("../models/simplePlanStore");
const {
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
  PAYMENT_METHODS,
} = require("./simplePlanRules");
const { parseISODate: parseDate, addDays: add } = require("./subscriptionRules");

function clean(value, max) {
  return String(value || "").trim().slice(0, max);
}

function customerInput(body) {
  const phone = normalizePhone(body.countryCode || "971", body.nationalNumber || body.phone);
  if (!phone) throw httpError(400, "Enter a valid phone number.");
  const fullName = clean(body.fullName, 150);
  if (fullName.length < 2) throw httpError(400, "Enter the customer name.");
  const email = clean(body.email, 150);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw httpError(400, "Enter a valid email address.");
  return {
    phone,
    fullName,
    email: email || null,
    address: clean(body.address, 300),
    allergies: clean(body.allergies, 500),
    allergyOther: clean(body.allergyOther, 200),
    diet: clean(body.diet, 40),
    dietOther: clean(body.dietOther, 200),
    instructions: clean(body.instructions, 500),
  };
}

function shapeCustomer(row) {
  if (!row) return null;
  return {
    id: row.id,
    fullName: row.full_name || "",
    phone: row.phone_e164,
    email: row.email || "",
    address: row.delivery_address || "",
    allergies: row.allergies || "",
    allergyOther: row.allergy_other || "",
    diet: row.diet || "",
    dietOther: row.diet_other || "",
    instructions: row.delivery_instructions || row.dislikes || "",
    planId: row.plan_id || null,
    planName: row.plan_code || "",
    planStatus: row.plan_id
      ? planDisplayStatus({
          status: row.plan_status,
          remainingMeals: Number(row.plan_total || 0) - Number(row.plan_delivered || 0),
          upcomingCount: row.plan_upcoming,
        })
      : "",
  };
}

function shapeDelivery(row) {
  return {
    id: row.id,
    deliveryDate: isoDate(row.delivery_date),
    mealsPlanned: Number(row.meals_planned),
    mealsDelivered: Number(row.meals_delivered),
    status: row.status,
  };
}

function shapePlan(row, deliveries, payments, { includeNotes, pauses }) {
  const shapedDeliveries = deliveries.map(shapeDelivery);
  const summary = counts(
    shapedDeliveries.map((item) => ({
      status: item.status,
      mealsPlanned: item.mealsPlanned,
      mealsDelivered: item.mealsDelivered,
      deliveryDate: item.deliveryDate,
    })),
    Number(row.total_meals)
  );
  const original = row.original_price_aed == null ? row.price_aed : row.original_price_aed;
  const money = paymentSummary({
    originalCents: Math.round(Number(original) * 100),
    discountCents: Math.round(Number(row.discount_aed || 0) * 100),
    payments: payments.map((item) => ({ amountCents: Math.round(Number(item.amount_aed) * 100) })),
  });
  return {
    id: row.id,
    customerId: row.customer_id,
    planName: row.plan_code,
    status: planDisplayStatus({
      status: row.status,
      remainingMeals: summary.remainingMeals,
      upcomingCount: summary.remainingDays,
    }),
    storedStatus: includeNotes ? row.status : undefined,
    mealsPerDelivery: Number(row.meals_per_delivery),
    purchasedDays: summary.purchasedDays,
    purchasedMeals: summary.purchasedMeals,
    deliveredMeals: summary.deliveredMeals,
    remainingMeals: summary.remainingMeals,
    completedDays: summary.completedDays,
    remainingDays: summary.remainingDays,
    weekdays: String(row.weekdays || "").split(",").filter(Boolean),
    startDate: isoDate(row.start_date),
    completionDate: summary.completionDate || isoDate(row.completion_date),
    deliveryTime: row.delivery_time || "",
    address: row.delivery_address || "",
    staffNotes: includeNotes ? row.staff_notes || "" : undefined,
    payment: money,
    paymentHistory: payments.map((item) => ({
      id: item.id,
      amount: centsToAmount(Math.round(Number(item.amount_aed) * 100)),
      paidOn: isoDate(item.paid_on),
      method: item.method,
      reference: item.reference_code || "",
      notes: includeNotes ? item.notes || "" : "",
    })),
    deliveries: shapedDeliveries,
    pauses: (pauses || []).map((item) => ({
      pauseStart: isoDate(item.pause_start),
      resumeOn: isoDate(item.resume_on),
      status: item.status,
    })),
  };
}

async function loadPlan(connection, id, includeNotes) {
  const row = await store.getPlan(connection, id);
  if (!row) throw httpError(404, "Meal plan not found.");
  const deliveries = await store.listDeliveries(connection, id);
  const payments = await store.paymentsFor(connection, id);
  const pauses = await store.pausesFor(connection, id);
  return { row, view: shapePlan(row, deliveries, payments, { includeNotes, pauses }) };
}

function duplicate(error) {
  return error && (error.code === "ER_DUP_ENTRY" || error.errno === 1062);
}

async function createCustomer(body) {
  const customer = customerInput(body);
  try {
    const id = await store.transaction((connection) => store.insertCustomer(connection, customer));
    return store.read((connection) => store.findCustomer(connection, id).then(shapeCustomer));
  } catch (error) {
    if (duplicate(error)) throw httpError(409, "That phone number is already registered.");
    throw error;
  }
}

async function updateCustomer(id, body) {
  const customer = customerInput(body);
  try {
    await store.transaction(async (connection) => {
      const existing = await store.findCustomer(connection, id);
      if (!existing) throw httpError(404, "Customer not found.");
      await store.updateCustomer(connection, id, customer);
    });
  } catch (error) {
    if (duplicate(error)) throw httpError(409, "That phone number is already registered.");
    throw error;
  }
  return store.read((connection) => store.findCustomer(connection, id).then(shapeCustomer));
}

async function removeCustomer(id, body) {
  if (body.confirm !== "DELETE") throw httpError(400, "Type DELETE to confirm removing this customer.");
  await store.transaction(async (connection) => {
    const existing = await store.findCustomer(connection, id);
    if (!existing) throw httpError(404, "Customer not found.");
    if (await store.orderCount(connection, id)) {
      throw httpError(409, "This customer has an existing website order, so the record was kept.");
    }
    if (await store.inquiryCount(connection, id)) {
      throw httpError(409, "This customer has a website inquiry, so the record was kept.");
    }
    await store.deleteCustomerGraph(connection, id);
  });
  return { removed: true };
}

async function setCustomerPassword(id, body) {
  const password = String(body.password || "");
  const problem = passwordError(password);
  if (problem) throw httpError(400, problem);
  const hash = await hashPassword(password);
  await store.transaction(async (connection) => {
    const existing = await store.findCustomer(connection, id);
    if (!existing) throw httpError(404, "Customer not found.");
    await portal.savePassword(id, hash);
  });
  return { updated: true };
}

async function createPlan(body) {
  const parsed = planInput(body, dubaiDate());
  if (parsed.error) throw httpError(400, parsed.error);
  const customerId = Number(body.customerId);
  if (!customerId) throw httpError(400, "Choose a customer.");
  try {
    const id = await store.transaction(async (connection) => {
      const customer = await store.findCustomer(connection, customerId);
      if (!customer) throw httpError(404, "Customer not found.");
      const planId = await store.insertPlan(connection, customerId, parsed.value);
      const plan = await store.getPlan(connection, planId);
      await store.audit(connection, plan, "created", { planName: parsed.value.planName });
      return planId;
    });
    return store.read((connection) => loadPlan(connection, id, true).then((item) => item.view));
  } catch (error) {
    if (duplicate(error)) throw httpError(409, "This customer already has an open meal plan.");
    throw error;
  }
}

async function updatePlan(id, body) {
  const parsed = planInput(body, dubaiDate());
  if (parsed.error) throw httpError(400, parsed.error);
  await store.transaction(async (connection) => {
    const current = await store.getPlan(connection, id);
    if (!current) throw httpError(404, "Meal plan not found.");
    if (current.status === "cancelled" || current.status === "completed") {
      throw httpError(409, "Completed and cancelled plans stay as history. Renew to start another plan.");
    }
    const existing = (await store.listDeliveries(connection, id)).map(shapeDelivery);
    const history = existing.filter((row) => ["delivered", "skipped", "cancelled"].includes(row.status));
    const deliveredMeals = history.reduce((sum, row) => sum + (row.status === "delivered" ? row.mealsDelivered || row.mealsPlanned : 0), 0);
    if (parsed.value.totalMeals < deliveredMeals) throw httpError(400, "Purchased meals cannot be less than meals already delivered.");
    const remaining = parsed.value.totalMeals - deliveredMeals;
    const lastKept = history.length ? history[history.length - 1].deliveryDate : null;
    const start = lastKept && lastKept >= parsed.value.startDate ? add(lastKept, 1) : parsed.value.startDate;
    const future = remaining ? buildSchedule({
      startDate: start,
      weekdays: parsed.value.weekdays,
      totalMeals: remaining,
      mealsPerDelivery: parsed.value.mealsPerDelivery,
    }) : [];
    const completion = future.length ? future[future.length - 1].deliveryDate : lastKept || parsed.value.startDate;
    await store.replaceFutureDeliveries(connection, id, future);
    await connectionExecutePlan(connection, id, parsed.value, completion, deliveredMeals);
    const plan = await store.getPlan(connection, id);
    await store.audit(connection, plan, "updated", { completion });
  });
  return store.read((connection) => loadPlan(connection, id, true).then((item) => item.view));
}

async function connectionExecutePlan(connection, id, plan, completion, deliveredMeals) {
  await connection.execute(
    `UPDATE meal_subscriptions
     SET plan_code = ?, meals_per_delivery = ?, delivery_day_count = ?, total_meals = ?, weekdays = ?, start_date = ?,
         completion_date = ?, price_aed = ?, original_price_aed = ?, discount_aed = ?, delivery_time = ?, staff_notes = ?,
         delivery_address = ?, delivered_meals = ?
     WHERE id = ?`,
    [
      plan.planName,
      plan.mealsPerDelivery,
      plan.purchasedDays,
      plan.totalMeals,
      plan.weekdays.join(","),
      plan.startDate,
      completion,
      (plan.finalCents / 100).toFixed(2),
      (plan.originalCents / 100).toFixed(2),
      (plan.discountCents / 100).toFixed(2),
      plan.deliveryTime || null,
      plan.staffNotes || null,
      plan.address || null,
      deliveredMeals,
      id,
    ]
  );
}

async function pausePlan(id, body) {
  const pauseStart = parseDate(body.pauseStart);
  const resumeOn = parseDate(body.resumeOn);
  if (!pauseStart || !resumeOn || resumeOn <= pauseStart) throw httpError(400, "Enter a pause start and a later resume date.");
  await store.transaction(async (connection) => {
    const current = await store.getPlan(connection, id);
    if (!current || !["active", "paused"].includes(current.status)) throw httpError(409, "Only an active plan can be paused.");
    const deliveries = (await store.listDeliveries(connection, id)).map(shapeDelivery);
    const weekdays = String(current.weekdays || "").split(",").filter(Boolean);
    const shifted = shiftForPause(deliveries, pauseStart, resumeOn, weekdays);
    const future = shifted.filter((row) => row.status === "scheduled" || row.status === "pending");
    await store.replaceFutureDeliveries(connection, id, future);
    const completion = shifted.length ? shifted[shifted.length - 1].deliveryDate : isoDate(current.completion_date);
    await connection.execute(
      "UPDATE meal_subscriptions SET status = 'paused', completion_date = ? WHERE id = ?",
      [isoDate(completion), id]
    );
    await store.recordPause(connection, current, pauseStart, resumeOn);
    await store.audit(connection, current, "paused", { pauseStart, resumeOn });
  });
  return store.read((connection) => loadPlan(connection, id, true).then((item) => item.view));
}

async function resumePlan(id) {
  await store.transaction(async (connection) => {
    const current = await store.getPlan(connection, id);
    if (!current || current.status !== "paused") throw httpError(409, "This plan is not paused.");
    await connection.execute("UPDATE meal_subscriptions SET status = 'active' WHERE id = ?", [id]);
    await store.endPause(connection, id);
    await store.audit(connection, current, "resumed", {});
  });
  return store.read((connection) => loadPlan(connection, id, true).then((item) => item.view));
}

async function renewPlan(id, body) {
  const parsed = planInput(body, dubaiDate());
  if (parsed.error) throw httpError(400, parsed.error);
  let planId;
  try {
    planId = await store.transaction(async (connection) => {
      const current = await store.getPlan(connection, id);
      if (!current) throw httpError(404, "Meal plan not found.");
      if (!["completed", "cancelled"].includes(current.status)) {
        throw httpError(409, "Renew after the current plan is completed or cancelled. Unused meals stay on the open plan.");
      }
      const created = await store.insertPlan(connection, current.customer_id, parsed.value);
      const plan = await store.getPlan(connection, created);
      await store.audit(connection, plan, "renewed", { previousPlanId: Number(id) });
      return created;
    });
  } catch (error) {
    if (duplicate(error)) throw httpError(409, "This customer already has an open meal plan.");
    throw error;
  }
  return store.read((connection) => loadPlan(connection, planId, true).then((item) => item.view));
}

async function cancelPlan(id, body) {
  const reason = clean(body.reason, 200);
  if (reason.length < 3) throw httpError(400, "Enter a reason before cancelling this plan.");
  await store.transaction(async (connection) => {
    const current = await store.getPlan(connection, id);
    if (!current) throw httpError(404, "Meal plan not found.");
    await connection.execute(
      "UPDATE subscription_deliveries SET status = 'cancelled' WHERE subscription_id = ? AND status IN ('scheduled','pending')",
      [id]
    );
    await connection.execute("UPDATE meal_subscriptions SET status = 'cancelled' WHERE id = ?", [id]);
    await store.audit(connection, current, "cancelled", { reason });
  });
  return store.read((connection) => loadPlan(connection, id, true).then((item) => item.view));
}

async function changeDelivery(id, body) {
  const nextStatus = String(body.status || "");
  await store.transaction(async (connection) => {
    const current = await store.lockDelivery(connection, id);
    if (!current) throw httpError(404, "Delivery not found.");
    const decision = deliveryChange(
      {
        status: current.status,
        mealsPlanned: Number(current.meals_planned),
        mealsDelivered: Number(current.meals_delivered),
      },
      nextStatus,
      body.reason
    );
    if (decision.error) throw httpError(400, decision.error);
    await store.saveDelivery(connection, id, decision.mealsDelivered, nextStatus);
    if (decision.delta) await store.addDeliveredMeals(connection, current.subscription_id, decision.delta);
    const plan = await store.getPlan(connection, current.subscription_id);
    const delivered = Number(plan.delivered_meals);
    const nextPlanStatus = delivered >= Number(plan.total_meals) && plan.status !== "cancelled" ? "completed" : plan.status === "completed" && delivered < Number(plan.total_meals) ? "active" : plan.status;
    if (nextPlanStatus !== plan.status) {
      await connection.execute("UPDATE meal_subscriptions SET status = ? WHERE id = ?", [nextPlanStatus, plan.id]);
    }
    await store.audit(connection, plan, "delivery", {
      deliveryId: id,
      from: current.status,
      to: nextStatus,
      delta: decision.delta,
      reason: decision.reason,
    });
  });
  return { updated: true };
}

async function addPayment(id, body) {
  const { toCents } = require("./subscriptionRules");
  const cents = toCents(body.amount);
  if (cents == null) throw httpError(400, "Enter the payment amount in AED.");
  const paidOn = parseDate(body.paidOn) || dubaiDate();
  const method = PAYMENT_METHODS.find((item) => item.id === body.method);
  if (!method) throw httpError(400, "Choose cash, bank transfer, card in person, or other.");
  await store.transaction(async (connection) => {
    const plan = await store.getPlan(connection, id);
    if (!plan) throw httpError(404, "Meal plan not found.");
    await store.insertPayment(connection, id, {
      amount: (cents / 100).toFixed(2),
      paidOn,
      method: method.id,
      reference: clean(body.reference, 80),
      notes: clean(body.notes, 200),
    });
    const payments = await store.paymentsFor(connection, id);
    const original = plan.original_price_aed == null ? plan.price_aed : plan.original_price_aed;
    const summary = paymentSummary({
      originalCents: Math.round(Number(original) * 100),
      discountCents: Math.round(Number(plan.discount_aed || 0) * 100),
      payments: payments.map((item) => ({ amountCents: Math.round(Number(item.amount_aed) * 100) })),
    });
    await store.setPaymentStatus(connection, id, summary.status);
    await store.audit(connection, plan, "payment", { amount: (cents / 100).toFixed(2), method: method.id });
  });
  return store.read((connection) => loadPlan(connection, id, true).then((item) => item.view));
}

async function dashboard() {
  const today = dubaiDate();
  return store.read(async (connection) => {
    const data = await store.dashboard(connection, today);
    return {
      totalCustomers: Number(data.customers.total),
      activePlans: Number(data.plans.activePlans || 0),
      pausedPlans: Number(data.plans.pausedPlans || 0),
      completedPlans: Number(data.plans.completedPlans || 0),
      expiredPlans: Number(data.plans.expiredPlans || 0),
      todayDeliveries: Number(data.todayRow.deliveries || 0),
      todayMeals: Number(data.todayRow.meals || 0),
      upcomingCompletions: data.completions.map((row) => ({
        id: row.id,
        customerName: row.customerName,
        planName: row.planName,
        completionDate: isoDate(row.completionDate),
      })),
      outstanding: centsToAmount(Math.round(Number(data.balance.outstanding) * 100)),
    };
  });
}

async function customers(search, status) {
  return store.read(async (connection) => {
    const rows = await store.listCustomers(connection, clean(search, 80), clean(status, 20));
    return rows.map(shapeCustomer);
  });
}

async function plans(customerId) {
  return store.read(async (connection) => {
    const [all] = customerId
      ? await connection.execute(
          `SELECT s.id FROM meal_subscriptions s
           JOIN customers c ON c.id = s.customer_id AND c.meal_portal = 1
           WHERE s.customer_id = ? ORDER BY s.id DESC`,
          [Number(customerId)]
        )
      : await connection.execute(
          `SELECT s.id FROM meal_subscriptions s
           JOIN customers c ON c.id = s.customer_id AND c.meal_portal = 1
           ORDER BY s.id DESC LIMIT 100`
        );
    const views = [];
    for (const row of all) {
      const loaded = await loadPlan(connection, row.id, true);
      views.push(loaded.view);
    }
    return views;
  });
}

async function deliveries(date) {
  const day = parseDate(date) || dubaiDate();
  return store.read(async (connection) => {
    const rows = await store.deliveriesOn(connection, day);
    return {
      date: day,
      meals: rows.reduce((sum, row) => sum + Number(row.meals_planned), 0),
      deliveries: rows.map((row) => ({
        id: row.id,
        customerName: row.full_name,
        phone: row.phone_e164,
        planName: row.plan_code,
        address: row.delivery_address || "",
        time: row.delivery_time || "",
        meals: Number(row.meals_planned),
        status: row.status,
        allergies: row.allergies || "",
        diet: row.diet || "",
        instructions: row.delivery_instructions || "",
        staffNotes: row.staff_notes || "",
      })),
    };
  });
}

async function customerHome(customerId) {
  return store.read(async (connection) => {
    const customer = shapeCustomer(await store.findCustomer(connection, customerId));
    if (!customer) throw httpError(404, "Customer not found.");
    const rows = await store.plansForCustomer(connection, customerId, { includeNotes: false });
    const planViews = [];
    for (const row of rows) {
      const loaded = await loadPlan(connection, row.id, false);
      planViews.push(loaded.view);
    }
    return { customer, plans: planViews };
  });
}

module.exports = {
  dashboard,
  customers,
  createCustomer,
  updateCustomer,
  removeCustomer,
  setCustomerPassword,
  plans,
  createPlan,
  updatePlan,
  pausePlan,
  resumePlan,
  renewPlan,
  cancelPlan,
  changeDelivery,
  addPayment,
  deliveries,
  customerHome,
};
