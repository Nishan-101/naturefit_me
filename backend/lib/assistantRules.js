const SUGGESTIONS = [
  "What plan am I on?",
  "How many meals are left?",
  "When is my next delivery?",
  "When does my plan finish?",
  "What is on my menu?",
  "What allergens are recorded?",
  "Where is my delivery?",
  "How do I pause for a vacation?",
  "How do I change my address?",
  "What is my outstanding balance?",
  "How do I request a renewal?",
  "How do I contact Nature Fit?",
];

const LINKS = {
  plan: { label: "Meal plan", href: "#planCard" },
  meals: { label: "Meal balance", href: "#mealCard" },
  dates: { label: "Subscription dates", href: "#dateCard" },
  calendar: { label: "Delivery calendar", href: "#calendarCard" },
  tracking: { label: "Delivery status", href: "#trackingCard" },
  pause: { label: "Vacation pause", href: "#pauseCard" },
  menu: { label: "Weekly menu", href: "#menuCard" },
  address: { label: "Delivery address", href: "#addressCard" },
  payment: { label: "Payment history", href: "#paymentCard" },
  renewal: { label: "Request renewal", href: "#renewalSection" },
};

const MEDICAL = /\b(diabetes|pregnant|pregnancy|diagnos|medicine|medication|doctor|clinician|blood sugar|blood pressure|kidney|cholesterol|medical advice|lose weight|weight loss)\b/;
const ALLERGEN_WORDS = /\b(allerg|allergen|gluten|nut|dairy|lactose|shellfish|peanut|sesame|soy|egg|safe)\b/;
const ACTION = /^(please |can you |could you )?(activate|approve|confirm|deduct|cancel|withdraw|change|set|update|pay|delete|remove)\b/;
const HOW = /\b(how|where|what) (do|can|to|should|is|are)\b/;

function questionInput(value) {
  if (typeof value !== "string") return { error: "Enter a question." };
  const text = value.replace(/\u0000/g, "").trim();
  if (!text) return { error: "Enter a question." };
  if (text.length > 300) return { error: "Keep the question under 300 characters." };
  return { value: text };
}

function normalize(text) {
  return text.toLowerCase().replace(/[^a-z0-9+ ]+/g, " ").replace(/\s+/g, " ").trim();
}

function has(text, phrases) {
  return phrases.some((phrase) => text.includes(phrase));
}

function formatDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const [year, month, day] = iso.split("-").map(Number);
  const names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return `${day} ${names[month - 1]} ${year}`;
}

function moneyToCents(value) {
  const text = String(value == null ? "" : value).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
}

function formatMoney(cents) {
  const abs = Math.abs(Number(cents) || 0);
  return `${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

function reply(intent, answer, linkIds, suggestionIndexes) {
  return {
    intent,
    answer,
    links: linkIds.map((id) => LINKS[id]).filter(Boolean),
    suggestions: suggestionIndexes.map((index) => SUGGESTIONS[index]).filter(Boolean),
  };
}

function planText(subscription) {
  if (!subscription) return "There is no meal plan on this signed-in account yet.";
  const days = (subscription.weekdays || []).join(", ");
  return `${subscription.planName || "Your meal plan"} is ${subscription.status || "recorded"}. Delivery weekdays: ${days || "not recorded"}. ${subscription.mealsPerDelivery || 0} meals are planned on a full delivery day.`;
}

function balanceText(subscription) {
  if (!subscription) return "Meal counts appear after Nature Fit activates a plan.";
  return `${subscription.purchasedMeals} purchased, ${subscription.deliveredMeals} delivered, and ${subscription.remainingMeals} remaining. Delivered meals stay in the history.`;
}

function nextDelivery(subscription, today) {
  const upcoming = (subscription && subscription.upcoming) || [];
  return upcoming.find((item) => item.date >= today) || null;
}

function dishesFrom(menu, today) {
  const found = [];
  ((menu && menu.days) || []).forEach((day) => {
    if (!day || day.kind !== "delivery" || (today && day.date < today)) return;
    (day.slots || []).forEach((slot) => {
      if (!slot.dish) {
        found.push({ missing: true, date: day.date, slot: slot.label || slot.slot });
        return;
      }
      found.push({ ...slot.dish, date: day.date, slot: slot.label || slot.slot });
    });
  });
  return found;
}

function nutritionSentence(dish) {
  const numbers = [
    ["calories", dish.calories, ""],
    ["protein", dish.proteinGrams, " g"],
    ["carbohydrates", dish.carbohydratesGrams, " g"],
    ["fat", dish.fatsGrams, " g"],
  ].filter((item) => item[1] != null && item[1] !== "");
  if (!numbers.length || dish.nutritionStatus === "unavailable") {
    return `${dish.name}: a nutrition figure has not been recorded.`;
  }
  const detail = numbers.map((item) => `${item[1]}${item[2]} ${item[0]}`).join(", ");
  const recorded = dish.nutritionStatus === "estimated" ? "estimated figures already recorded" : "recorded figures";
  return `${dish.name}: ${detail}. These are ${recorded}, not an estimate added by the assistant.`;
}

function allergenSentence(dish) {
  const recorded = [dish.allergens, dish.allergenNote].map((item) => String(item || "").trim()).filter(Boolean).join(". ");
  if (!recorded) {
    return `${dish.name}: no allergen was recorded. That is not a guarantee that the dish is free of allergens.`;
  }
  return `${dish.name}: recorded allergen note: ${recorded}. This repeats the record only and is not a guarantee that the dish is safe.`;
}

function namedDish(text, dishes) {
  return dishes.find((dish) => dish.name && text.includes(String(dish.name).toLowerCase()));
}

function answerQuestion(question, context) {
  const text = normalize(question);
  const possessive = (String(question).match(/\b([A-Za-z]{3,})'s\b/g) || [])
    .map((item) => item.replace(/'s$/i, "").toLowerCase())
    .filter((name) => !["what", "that", "it", "there", "here", "today", "week", "plan", "meal", "nature", "let"].includes(name));
  if (possessive.length || has(text, ["another customer", "someone else", "other customer", "their account"])) {
    return reply("private", "I can only use the account that is signed in. I cannot look up another customer.", ["plan"], [0, 11]);
  }
  const subscription = context.subscription || null;
  const today = context.today || "";
  const dishes = dishesFrom(context.menu, today);
  const named = namedDish(text, dishes);

  if (MEDICAL.test(text) || (/\bsafe\b/.test(text) && !ALLERGEN_WORDS.test(text))) {
    return reply(
      "medical",
      "I cannot give medical advice or tell you whether a meal is right for a health condition. Please speak with a clinician. Nature Fit can discuss the ingredients that were recorded.",
      ["menu"],
      [5, 4, 11]
    );
  }
  if (has(text, ["pay now", "card payment", "charge my card"])) {
    return reply(
      "payment",
      "There is no Pay Now button. Nature Fit records payments manually and contacts you directly. This page does not collect a payment or start a plan.",
      ["payment"],
      [9, 10, 11]
    );
  }
  if (ACTION.test(text) && !HOW.test(text)) {
    return reply(
      "read-only",
      "I can explain what is recorded, and I cannot change it. I cannot activate a plan, approve a request, change an address, deduct a meal, or confirm a payment. Use the form in your portal, or message Nature Fit on WhatsApp.",
      ["plan", "address", "payment", "renewal"],
      [7, 8, 10]
    );
  }
  if (has(text, ["whatsapp", "contact", "call nature", "phone number", "talk to nature", "reach nature", "email nature"])) {
    return reply(
      "contact",
      "Message Nature Fit on WhatsApp at +971 50 248 3083. The button below opens that chat. This assistant cannot send the message for you.",
      ["plan"],
      [11, 10, 7]
    );
  }
  if (has(text, ["renew", "renewal", "next plan", "another plan", "extend"])) {
    const request = context.renewal && context.renewal.request;
    const lines = [
      "A renewal request asks Nature Fit to contact you about pricing and payment. It does not take payment and does not start the next plan.",
    ];
    if (request) lines.push(`Your latest request is ${request.statusLabel || request.status} for ${request.planName || "a meal plan"}.`);
    else lines.push("There is no renewal request on this account yet. Use Request Renewal in your portal.");
    if (context.renewal && context.renewal.nextPlan) {
      lines.push(`A next plan is queued from ${formatDate(context.renewal.nextPlan.startDate) || "a later date"}. Nature Fit activates it only after the current plan is finished and payment is confirmed.`);
    }
    return reply("renewal", lines.join(" "), ["renewal"], [10, 1, 11]);
  }
  if (has(text, ["pause", "vacation", "holiday", "resume", "skip"])) {
    const pause = subscription && subscription.pause;
    const lines = [
      `Use the vacation form to choose the first day to skip and the day deliveries should return. Unused meals move forward. Delivered meals stay in the history. The Dubai change deadline is ${subscription && subscription.deadline ? subscription.deadline : "18:00"}.`,
    ];
    if (pause) lines.push(`A ${pause.status} pause runs from ${formatDate(pause.pauseStart)} until ${formatDate(pause.resumeOn)}.`);
    else lines.push("There is no open pause on this account.");
    return reply("pause", lines.join(" "), ["pause"], [7, 2, 8]);
  }
  if (has(text, ["address", "location", "deliver to", "where do you deliver", "instructions"])) {
    const lines = [
      "Use the delivery address form for a new address. Changes before the Dubai deadline can apply immediately. Later changes wait for Nature Fit.",
    ];
    if (subscription && subscription.address) lines.push(`The address recorded for this account is ${subscription.address}.`);
    else lines.push("No delivery address is recorded on this account yet.");
    if (subscription && subscription.pendingAddress) lines.push("An address change is waiting for Nature Fit.");
    return reply("address", lines.join(" "), ["address"], [8, 2, 11]);
  }
  if (has(text, ["pay", "paid", "payment", "balance due", "outstanding", "price", "invoice", "aed"])) {
    if (!subscription) return reply("payment", "Payment history appears after a plan is recorded. Nature Fit collects payment directly. There is no Pay Now button.", ["payment"], [9, 11]);
    const payments = subscription.payments || [];
    const price = moneyToCents(subscription.priceAed);
    const paid = payments.reduce((sum, item) => sum + (moneyToCents(item.amountAed) || 0), 0);
    const lines = payments.length
      ? payments.slice(0, 6).map((item) => `AED ${item.amountAed} on ${formatDate(item.paidOn)} by ${item.methodLabel || item.method}.`)
      : ["No payment has been recorded on this plan yet."];
    if (price == null) lines.push("An agreed price has not been recorded.");
    else if (paid >= price) lines.push(`The recorded payments cover the agreed price of AED ${formatMoney(price)}.`);
    else lines.push(`AED ${formatMoney(price - paid)} remains on the agreed price of AED ${formatMoney(price)}.`);
    lines.push("Nature Fit records payments manually. There is no Pay Now button, and this page does not collect a payment.");
    return reply("payment", lines.join(" "), ["payment"], [9, 10, 11]);
  }
  if (named || has(text, ["nutrition", "calorie", "protein", "carbohydrate", "carb", "fat", "allergen", "allergy", "ingredient", "safe"])) {
    const chosen = named ? [named] : dishes.filter((dish) => dish.name).slice(0, 4);
    if (!chosen.length) {
      return reply(
        "nutrition",
        "No published dish was found for an upcoming delivery. Nutrition is shown only when a figure was already recorded. I cannot guarantee allergen safety.",
        ["menu"],
        [5, 4, 11]
      );
    }
    const nutrition = has(text, ["allergen", "allergy", "safe"]) && !has(text, ["calorie", "protein", "carb", "fat", "nutrition"]);
    const lines = chosen.map((dish) => (nutrition ? allergenSentence(dish) : `${nutritionSentence(dish)} ${allergenSentence(dish)}`));
    lines.push("Allergen notes repeat the record only. They are not a promise that a meal is safe.");
    return reply("nutrition", lines.join(" "), ["menu"], [5, 4, 2]);
  }
  if (has(text, ["menu", "what am i eating", "this week", "dish", "breakfast", "lunch", "dinner"])) {
    if (!dishes.length) {
      return reply("menu", "No published meal was found for an upcoming delivery on this account. Draft menus stay hidden.", ["menu"], [4, 5, 2]);
    }
    const lines = dishes.slice(0, 6).map((dish) => (
      dish.missing
        ? `${formatDate(dish.date)} ${dish.slot}: a dish has not been published.`
        : `${formatDate(dish.date)} ${dish.slot}: ${dish.name}.`
    ));
    return reply("menu", lines.join(" "), ["menu"], [4, 5, 2]);
  }
  if (has(text, ["next delivery", "when is my delivery", "when is the next", "next meal"])) {
    const next = nextDelivery(subscription, today);
    if (!next) return reply("delivery", "There is no upcoming delivery on this account.", ["calendar"], [2, 6, 7]);
    return reply("delivery", `The next delivery is ${formatDate(next.date)}. Its status is ${next.statusLabel || next.status}.`, ["calendar", "tracking"], [2, 6, 3]);
  }
  if (has(text, ["where is", "delivery status", "tracking", "out for", "on the way", "preparing", "delivered"])) {
    const active = ((subscription && subscription.upcoming) || []).find((item) => ["preparing", "ready", "out"].includes(item.status));
    const next = active || nextDelivery(subscription, today);
    const history = ((subscription && subscription.history) || []).filter((item) => item.status === "delivered");
    const lines = [];
    if (next) lines.push(`The next open delivery is ${formatDate(next.date)} and is ${next.statusLabel || next.status}.`);
    else lines.push("There is no open delivery on this account.");
    if (history.length) lines.push(`The latest confirmed delivery was ${formatDate(history[history.length - 1].date)}.`);
    return reply("tracking", lines.join(" "), ["tracking", "calendar"], [6, 2, 1]);
  }
  if (has(text, ["finish", "end", "completion", "complete", "how long", "when does my plan", "when does the plan"])) {
    if (!subscription || !subscription.completionDate) return reply("dates", "An expected completion date appears after a plan is recorded.", ["dates"], [3, 1]);
    return reply("dates", `This plan is expected to finish on ${formatDate(subscription.completionDate)}. It started on ${formatDate(subscription.startDate)}. A vacation can move the expected date.`, ["dates"], [3, 7, 10]);
  }
  if (has(text, ["how many", "remaining", "left", "purchased", "delivered", "meal count", "meals"])) {
    return reply("balance", balanceText(subscription), ["meals"], [1, 2, 10]);
  }
  if (has(text, ["plan", "subscription", "status", "what am i on", "which plan"])) {
    return reply("plan", planText(subscription), ["plan", "meals", "dates"], [0, 1, 3]);
  }
  if (has(text, ["hello", "hi", "hey", "help", "what can you", "what do you know"])) {
    return reply(
      "help",
      "I can answer from your signed-in meal plan, meal counts, next delivery, expected completion, weekly menu, recorded nutrition and allergens, delivery status, vacation steps, address steps, manual payments, and renewal requests. I cannot change those records.",
      ["plan"],
      [0, 1, 2]
    );
  }
  return reply(
    "unknown",
    "I cannot answer that from your Nature Fit record. Try a question about your plan, meals, delivery, menu, pause, address, payment, or renewal. I will not guess.",
    ["plan", "menu", "payment"],
    [0, 4, 11]
  );
}

module.exports = {
  SUGGESTIONS,
  questionInput,
  answerQuestion,
};
