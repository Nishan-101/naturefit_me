const { httpError } = require("../config/session");
const rules = require("./subscriptionRules");
const menuRules = require("./menuRules");
const menuStore = require("../models/menuStore");
const subscriptions = require("../models/subscriptionStore");

function presentDish(dish) {
  if (!dish) return null;
  const unavailable = dish.nutritionStatus === "unavailable";
  return {
    id: dish.id,
    name: dish.name,
    description: dish.description,
    imagePath: dish.imagePath,
    calories: unavailable ? null : dish.calories,
    proteinGrams: unavailable ? null : dish.proteinGrams,
    carbohydratesGrams: unavailable ? null : dish.carbohydratesGrams,
    fatsGrams: unavailable ? null : dish.fatsGrams,
    ingredients: dish.ingredients,
    allergens: dish.allergens,
    allergenNote: dish.allergenNote,
    nutritionStatus: dish.nutritionStatus,
    active: dish.active,
  };
}

function dishInput(body, sourceKey) {
  const name = String((body && body.name) || "").trim();
  const description = String((body && body.description) || "").trim();
  if (name.length < 2 || name.length > 150) return { error: "Enter the dish name." };
  if (description.length < 8 || description.length > 2000) return { error: "Enter a short description from the existing menu." };
  const image = menuRules.imagePath(body && body.imagePath);
  if (image && image.error) return image;
  const nutrition = menuRules.nutritionFrom(body || {});
  if (nutrition.error) return nutrition;
  return {
    value: {
      sourceKey: sourceKey || null,
      name,
      description,
      imagePath: image,
      ingredients: String((body && body.ingredients) || "").trim().slice(0, 2000),
      allergens: String((body && body.allergens) || "").trim().slice(0, 400),
      allergenNote: String((body && body.allergenNote) || "").trim().slice(0, 500),
      ...nutrition,
    },
  };
}

async function openSubscription(customerId) {
  const rows = await subscriptions.listForCustomer(customerId);
  return rows.find((row) => row.status === "active") || rows.find((row) => row.status === "pending") || null;
}

async function pauseFor(subscriptionId) {
  const pauses = await subscriptions.listPauses(subscriptionId);
  return pauses.find((item) => item.status === "active") || null;
}

async function weekFor(customerId, weekStart, allowDraft) {
  const subscription = await openSubscription(customerId);
  if (!subscription) return { subscription: null, week: null };
  const start = menuRules.mondayOf(weekStart || rules.dubaiDate());
  if (!start) throw httpError(400, "Enter a week that starts on Monday.");
  const menu = await menuStore.findMenuByWeek(start);
  const showDishes = Boolean(menu) && (menu.status === "published" || allowDraft);
  const [deliveries, pause, assignments] = await Promise.all([
    subscriptions.listDeliveries(subscription.id),
    pauseFor(subscription.id),
    showDishes ? menuStore.listAssignments(menu.id) : Promise.resolve([]),
  ]);
  const built = menuRules.buildCustomerWeek({
    weekStart: start,
    subscription,
    deliveries,
    pause,
    assignments: assignments.map((item) => ({ ...item, dish: presentDish(item.dish) })),
  });
  if (built.error) throw httpError(400, built.error);
  return { subscription, menu, week: built };
}

function assertEditable(menu, date) {
  if (menu.status === "published" && date < rules.dubaiDate()) {
    throw httpError(400, "Published meals on past dates stay in the history.");
  }
}

const menuService = {
  listDishes(includeInactive) {
    return menuStore.listDishes(includeInactive).then((rows) => rows.map(presentDish));
  },

  async saveDish(body, id) {
    const parsed = dishInput(body);
    if (parsed.error) throw httpError(400, parsed.error);
    const saved = await menuStore.saveDish(parsed.value, id ? Number(id) : 0);
    return presentDish(saved);
  },

  async deactivateDish(id) {
    const changed = await menuStore.setDishActive(Number(id), false);
    if (!changed) throw httpError(404, "That dish was not found.");
    return menuStore.getDish(Number(id)).then(presentDish);
  },

  async openWeek(weekStart) {
    const start = menuRules.mondayOf(weekStart);
    if (!start || start !== weekStart) throw httpError(400, "The menu week must start on Monday.");
    const existing = await menuStore.findMenuByWeek(start);
    const menu = existing || (await menuStore.createMenu(start));
    const assignments = await menuStore.listAssignments(menu.id);
    return { menu, assignments: assignments.map((item) => ({ ...item, dish: presentDish(item.dish) })) };
  },

  async assign(menuId, body) {
    const menu = await menuStore.getMenu(Number(menuId));
    if (!menu) throw httpError(404, "That menu was not found.");
    const date = rules.parseISODate(body && body.serviceDate);
    const slot = menuRules.slotById(body && body.mealSlot);
    const plan = menuRules.planById(body && body.planCode);
    const dish = await menuStore.getDish(Number(body && body.dishId));
    const customerId = Number(body && body.customerId) || 0;
    if (!date) throw httpError(400, "Enter the delivery date.");
    if (date < menu.weekStart || date > rules.addDays(menu.weekStart, 6)) throw httpError(400, "That date is outside this menu week.");
    if (!slot) throw httpError(400, "Choose breakfast, lunch, dinner, or the fourth meal.");
    if (!plan) throw httpError(400, "Choose Fat Loss, Balanced Diet, Healthy Lifestyle, or Muscle Gain.");
    if (!dish || !dish.active) throw httpError(400, "Choose an active dish.");
    if (customerId) {
      const customer = await subscriptions.listForCustomer(customerId);
      if (!customer.length) throw httpError(404, "That customer was not found.");
    }
    assertEditable(menu, date);
    await menuStore.upsertAssignment({
      menuId: menu.id,
      serviceDate: date,
      mealSlot: slot.id,
      planCode: plan.id,
      customerId,
      dishId: dish.id,
    });
    return this.openWeek(menu.weekStart);
  },

  async copyWeek(body) {
    const from = menuRules.mondayOf(body && body.fromWeekStart);
    const to = menuRules.mondayOf(body && body.toWeekStart);
    if (!from || !to || from !== body.fromWeekStart || to !== body.toWeekStart) {
      throw httpError(400, "Copy between weeks that start on Monday.");
    }
    if (from === to) throw httpError(400, "Choose a different week to copy into.");
    const source = await menuStore.findMenuByWeek(from);
    if (!source) throw httpError(404, "That week does not have a menu yet.");
    let target = await menuStore.findMenuByWeek(to);
    if (target && target.status === "published") throw httpError(400, "A published week is kept as history. Copy into a new week.");
    if (!target) target = await menuStore.createMenu(to);
    const rows = await menuStore.listAssignments(source.id);
    const shift = daysBetween(from, to);
    await menuStore.replaceAssignments(
      target.id,
      rows.map((row) => ({
        serviceDate: rules.addDays(row.serviceDate, shift),
        mealSlot: row.mealSlot,
        planCode: row.planCode,
        customerId: row.customerId,
        dishId: row.dish.id,
      }))
    );
    return this.openWeek(to);
  },

  async publish(menuId) {
    const menu = await menuStore.getMenu(Number(menuId));
    if (!menu) throw httpError(404, "That menu was not found.");
    if (menu.status === "published") return { menu, unchanged: true };
    const changed = await menuStore.publishMenu(menu.id);
    if (!changed) throw httpError(409, "That menu was already published.");
    return { menu: await menuStore.getMenu(menu.id), unchanged: false };
  },

  async preview(menuId, customerId) {
    const menu = await menuStore.getMenu(Number(menuId));
    if (!menu) throw httpError(404, "That menu was not found.");
    const result = await weekFor(Number(customerId), menu.weekStart, true);
    if (!result.subscription) throw httpError(404, "That customer does not have a subscription.");
    return { menu, customerId: result.subscription.customerId, planCode: result.subscription.planCode, week: result.week };
  },

  async customerMenu(customerId, weekStart) {
    let requested = weekStart ? menuRules.mondayOf(weekStart) : "";
    if (weekStart && requested !== weekStart) throw httpError(400, "Enter a week that starts on Monday.");
    if (!requested) {
      const subscription = await openSubscription(customerId);
      const deliveries = subscription ? await subscriptions.listDeliveries(subscription.id) : [];
      const today = rules.dubaiDate();
      const next = deliveries.find((item) => item.status === "scheduled" && item.deliveryDate >= today);
      requested = menuRules.mondayOf(next ? next.deliveryDate : today);
    }
    const result = await weekFor(Number(customerId), requested, false);
    const publishedWeeks = await menuStore.listPublishedWeeks();
    const pauseWeeks = [];
    if (result.subscription) {
      const pause = await pauseFor(result.subscription.id);
      let cursor = pause ? menuRules.mondayOf(pause.pauseStart) : "";
      while (cursor && pause && cursor < pause.resumeOn) {
        pauseWeeks.push(cursor);
        cursor = rules.addDays(cursor, 7);
      }
    }
    return {
      weekStart: requested,
      planCode: result.subscription ? result.subscription.planCode : "",
      published: Boolean(result.menu && result.menu.status === "published"),
      previousWeeks: Array.from(new Set(publishedWeeks.concat(pauseWeeks))).filter((item) => item && item !== requested).sort(),
      days: result.week ? result.week.days : [],
      notice:
        "Allergen notes repeat what was recorded for the dish. They are not a promise that a meal is safe for every allergy. Nutrition is shown only when a figure was already recorded.",
    };
  },

  async requestChange(customerId, body) {
    const subscription = await openSubscription(customerId);
    if (!subscription || subscription.status !== "active") throw httpError(400, "Meal requests are available on an active subscription.");
    const date = rules.parseISODate(body && body.serviceDate);
    const slot = menuRules.slotById(body && body.mealSlot);
    const note = String((body && body.note) || "").trim();
    if (!date || date < rules.dubaiDate()) throw httpError(400, "Choose an upcoming delivery date.");
    if (!slot) throw httpError(400, "Choose the meal you want to change.");
    if (note.length < 5 || note.length > 500) throw httpError(400, "Tell Nature Fit what you would prefer, in a short note.");
    const deliveries = await subscriptions.listDeliveries(subscription.id);
    const delivery = deliveries.find((item) => item.deliveryDate === date && item.status === "scheduled");
    if (!delivery) throw httpError(400, "That date does not have a scheduled delivery.");
    const slotIndex = menuRules.SLOTS.findIndex((item) => item.id === slot.id);
    if (slotIndex < 0 || slotIndex >= delivery.mealsPlanned) throw httpError(400, "That meal is not part of this delivery.");
    const id = await menuStore.insertRequest({
      customerId: subscription.customerId,
      subscriptionId: subscription.id,
      serviceDate: date,
      mealSlot: slot.id,
      note,
      mentionsAllergy: menuRules.mentionsAllergy(note),
    });
    return { id, mentionsAllergy: menuRules.mentionsAllergy(note), status: "pending" };
  },

  listRequests() {
    return menuStore.listRequests();
  },

  async reviewRequest(id, decision, body) {
    const request = await menuStore.getRequest(Number(id));
    if (decision !== "approved" && decision !== "rejected") throw httpError(400, "Approve or reject the request.");
    if (!request || request.status !== "pending") throw httpError(400, "That request is not waiting.");
    if (decision === "approved" && request.mentionsAllergy && !(body && body.confirmAllergenReview)) {
      throw httpError(400, "Allergy-related requests stay pending until a person confirms they reviewed the allergen note.");
    }
    const status = decision === "approved" ? "approved" : "rejected";
    const changed = await menuStore.reviewRequest(request.id, status);
    if (!changed) throw httpError(409, "That request was already reviewed.");
    return { ...request, status };
  },
};

function daysBetween(start, end) {
  const [startYear, startMonth, startDay] = start.split("-").map(Number);
  const [endYear, endMonth, endDay] = end.split("-").map(Number);
  const startUtc = Date.UTC(startYear, startMonth - 1, startDay);
  const endUtc = Date.UTC(endYear, endMonth - 1, endDay);
  return Math.round((endUtc - startUtc) / 86400000);
}

module.exports = { menuService };
