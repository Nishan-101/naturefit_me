const { httpError } = require("../config/session");
const rules = require("./subscriptionRules");
const renewalRules = require("./renewalRules");

const CONFIRMATION = "Nature Fit will contact you directly about pricing and payment. This request does not take payment and does not start the next plan.";

function presentMoney(cents) {
  return rules.centsToAmount(cents);
}

function presentRequest(row) {
  if (!row) return null;
  const weekdays = Array.isArray(row.weekdays) ? row.weekdays : String(row.weekdays || "").split(",").filter(Boolean);
  return {
    id: row.id,
    customerId: row.customerId,
    subscriptionId: row.subscriptionId,
    queuedSubscriptionId: row.queuedSubscriptionId || null,
    planCode: row.planCode,
    planName: rules.labelFor(rules.PLANS, row.planCode),
    mealsPerDelivery: row.mealsPerDelivery,
    deliveryDayCount: row.deliveryDayCount,
    weekdays: weekdays.map((id) => rules.labelFor(rules.WEEKDAYS, id)),
    weekdayIds: weekdays,
    notes: row.notes || "",
    status: row.status,
    statusLabel: renewalRules.requestLabel(row.status),
    customerName: row.customerName || "",
    phone: row.phone || "",
    email: row.email || "",
  };
}

function createRenewalService(store, options = {}) {
  const today = options.today || (() => rules.dubaiDate());

  async function settingsOf(tx) {
    return tx.getReminderSettings();
  }

  async function basisSubscription(tx, customerId, fallbackId) {
    return (await tx.findOpenSubscription(customerId)) || (await tx.getSubscription(fallbackId));
  }

  async function assertNoOverlap(tx, customerId, deliveries, ignoreId) {
    const subscriptions = await tx.listCustomerSubscriptions(customerId);
    for (const subscription of subscriptions) {
      if (subscription.id === ignoreId || subscription.status === "cancelled") continue;
      const existing = await tx.listDeliveries(subscription.id);
      if (renewalRules.schedulesOverlap(deliveries, existing)) {
        return "Those delivery dates overlap another subscription. The queued plan was not changed.";
      }
    }
    return "";
  }

  return {
    confirmation: CONFIRMATION,

    async customerState(customerId, subscription) {
      const id = Number(customerId);
      const [request, settings] = await Promise.all([store.findLatestRenewal(id), store.getReminderSettings()]);
      const queued = request && request.queuedSubscriptionId ? await store.getSubscriptionRow(request.queuedSubscriptionId) : null;
      const ownQueued = queued && queued.customerId === id ? queued : null;
      return {
        confirmation: CONFIRMATION,
        request: presentRequest(request),
        nextPlan: ownQueued
          ? {
              id: ownQueued.id,
              planName: rules.labelFor(rules.PLANS, ownQueued.planCode),
              status: ownQueued.status,
              paymentStatus: ownQueued.paymentStatus,
              startDate: ownQueued.startDate,
              completionDate: ownQueued.completionDate,
              purchasedMeals: ownQueued.totalMeals,
              message: "This next plan is queued. Nature Fit activates it only after the current plan is finished and payment is confirmed.",
            }
          : null,
        reminders: renewalRules.customerReminders({
          subscription,
          today: today(),
          remainingMeals: settings.remainingMeals,
          completionDays: settings.completionDays,
        }),
      };
    },

    async requestRenewal(customerId, body) {
      const parsed = renewalRules.renewalRequestInput(body);
      if (parsed.error) throw httpError(400, parsed.error);
      try {
        return await store.transaction(async (tx) => {
          const rows = await tx.listCustomerSubscriptions(Number(customerId));
          const current = rows.find((item) => item.status === "active") || rows.find((item) => item.status === "completed");
          if (!current) throw httpError(400, "Renewal is available after a meal plan is active.");
          const open = await tx.findOpenRenewal(current.customerId);
          if (open) throw httpError(409, "A renewal request is already open.");
          const id = await tx.insertRenewal({
            customerId: current.customerId,
            subscriptionId: current.id,
            ...parsed.value,
            status: "pending",
          });
          await tx.insertAudit({
            subscriptionId: current.id,
            customerId: current.customerId,
            action: "renewal_requested",
            detail: {
              actor: "customer",
              requestId: id,
              planCode: parsed.value.planCode,
              mealsPerDelivery: parsed.value.mealsPerDelivery,
              deliveryDayCount: parsed.value.deliveryDayCount,
              weekdays: parsed.value.weekdays,
            },
          });
          return { request: presentRequest(await tx.getRenewal(id)), confirmation: CONFIRMATION };
        });
      } catch (error) {
        if (error && error.code === "ER_DUP_ENTRY") throw httpError(409, "A renewal request is already open.");
        throw error;
      }
    },

    async withdraw(customerId, requestId) {
      return store.transaction(async (tx) => {
        const request = await tx.getRenewal(Number(requestId));
        if (!request || request.customerId !== Number(customerId)) throw httpError(404, "That renewal request was not found.");
        if (request.status !== "pending") throw httpError(400, "A request can be withdrawn only before Nature Fit confirms it.");
        const changed = await tx.updateRenewal(request.id, { status: "withdrawn" });
        if (!changed) throw httpError(409, "That request was already updated.");
        await tx.insertAudit({
          subscriptionId: request.subscriptionId,
          customerId: request.customerId,
          action: "renewal_withdrawn",
          detail: { actor: "customer", requestId: request.id },
        });
        return { request: presentRequest(await tx.getRenewal(request.id)), confirmation: CONFIRMATION };
      });
    },

    async board() {
      const [requests, candidates, settings] = await Promise.all([
        store.listRenewals(),
        store.listReminderCandidates(),
        store.getReminderSettings(),
      ]);
      const current = today();
      const approaching = [];
      const completed = [];
      candidates.forEach((row) => {
        const remaining = row.totalMeals - row.deliveredMeals;
        const view = {
          subscriptionId: row.id,
          customerId: row.customerId,
          customerName: row.customerName,
          phone: row.phone,
          email: row.email,
          status: row.status,
          remainingMeals: remaining,
          completionDate: row.completionDate,
        };
        if (row.status === "completed") completed.push(view);
        const due = renewalRules.customerReminders({
          subscription: { status: row.status, remainingMeals: remaining, completionDate: row.completionDate },
          today: current,
          remainingMeals: settings.remainingMeals,
          completionDays: settings.completionDays,
        });
        if (row.status === "active" && due.length) approaching.push({ ...view, reminders: due });
      });
      const grouped = { pending: [], contacted: [], awaitingPayment: [], confirmed: [], closed: [] };
      requests.forEach((row) => {
        const item = presentRequest(row);
        if (row.status === "pending") grouped.pending.push(item);
        else if (row.status === "contacted") grouped.contacted.push(item);
        else if (row.status === "awaiting_payment") grouped.awaitingPayment.push(item);
        else if (row.status === "confirmed" || row.status === "activated") grouped.confirmed.push(item);
        else grouped.closed.push(item);
      });
      return { settings, approaching, completed, ...grouped, confirmation: CONFIRMATION };
    },

    async saveSettings(body) {
      const parsed = renewalRules.reminderSettingsInput(body);
      if (parsed.error) throw httpError(400, parsed.error);
      await store.transaction(async (tx) => {
        await tx.setReminderSettings(parsed.value);
      });
      return parsed.value;
    },

    async sendDueReminders(sendEmail) {
      const snapshot = await this.board();
      const sent = [];
      const skipped = [];
      const people = snapshot.approaching.concat(
        snapshot.completed.map((item) => ({
          ...item,
          reminders: [{ kind: "completion", message: "This meal plan is complete." }],
        }))
      );
      for (const person of people) {
        for (const reminder of person.reminders || []) {
          const claimed = await store.claimDispatch({
            customerId: person.customerId,
            subscriptionId: person.subscriptionId,
            kind: reminder.kind,
          });
          if (!claimed) {
            skipped.push({ customerId: person.customerId, kind: reminder.kind });
            continue;
          }
          if (!person.email) {
            skipped.push({ customerId: person.customerId, kind: reminder.kind, reason: "no email" });
            continue;
          }
          await sendEmail({
            to: person.email,
            name: person.customerName,
            message: reminder.message,
          });
          sent.push({ customerId: person.customerId, kind: reminder.kind });
        }
      }
      return { sent: sent.length, skipped: skipped.length };
    },

    async markContacted(requestId) {
      return store.transaction(async (tx) => {
        const request = await tx.getRenewal(Number(requestId));
        if (!request || request.status !== "pending") throw httpError(400, "Only a pending request can be marked as contacted.");
        await tx.updateRenewal(request.id, { status: "contacted" });
        await tx.insertAudit({
          subscriptionId: request.subscriptionId,
          customerId: request.customerId,
          action: "renewal_contacted",
          detail: { actor: "staff", requestId: request.id },
        });
        return presentRequest(await tx.getRenewal(request.id));
      });
    },

    async quote(requestId, body) {
      const priceCents = rules.toCents(body && body.priceAed);
      if (priceCents == null) throw httpError(400, "Enter the agreed price in AED.");
      try {
        return await store.transaction(async (tx) => {
          const request = await tx.getRenewal(Number(requestId));
          if (!request || !["pending", "contacted"].includes(request.status)) {
            throw httpError(400, "Record a price while the request is pending or contacted.");
          }
          const existing = await tx.findQueuedSubscription(request.customerId);
          if (existing) throw httpError(409, "This customer already has a queued renewal.");
          const basis = await basisSubscription(tx, request.customerId, request.subscriptionId);
          if (!basis) throw httpError(404, "That subscription was not found.");
          const startDate = renewalRules.laterDate(rules.addDays(basis.completionDate, 1), today());
          const schedule = renewalRules.queuedSchedule(request, startDate);
          if (schedule.error) throw httpError(400, schedule.error);
          const overlap = await assertNoOverlap(tx, request.customerId, schedule.value.deliveries);
          if (overlap) throw httpError(400, overlap);
          const queuedId = await tx.insertSubscription({
            customerId: request.customerId,
            planCode: request.planCode,
            mealsPerDelivery: request.mealsPerDelivery,
            deliveryDayCount: request.deliveryDayCount,
            totalMeals: schedule.value.deliveries.reduce((sum, item) => sum + item.mealsPlanned, 0),
            weekdays: request.weekdays,
            startDate,
            completionDate: schedule.value.completionDate,
            priceCents,
            paymentStatus: "pending",
            status: "queued",
          });
          await tx.insertDeliveries(queuedId, schedule.value.deliveries);
          await tx.updateRenewal(request.id, { status: "awaiting_payment", queuedSubscriptionId: queuedId });
          await tx.insertAudit({
            subscriptionId: request.subscriptionId,
            customerId: request.customerId,
            action: "renewal_quoted",
            detail: { actor: "staff", requestId: request.id, queuedSubscriptionId: queuedId, priceAed: presentMoney(priceCents) },
          });
          await tx.insertAudit({
            subscriptionId: queuedId,
            customerId: request.customerId,
            action: "renewal_queued",
            detail: {
              actor: "staff",
              requestId: request.id,
              priceAed: presentMoney(priceCents),
              startDate,
              completionDate: schedule.value.completionDate,
              purchasedMeals: schedule.value.deliveries.reduce((sum, item) => sum + item.mealsPlanned, 0),
            },
          });
          return presentRequest(await tx.getRenewal(request.id));
        });
      } catch (error) {
        if (error && error.code === "ER_DUP_ENTRY") throw httpError(409, "This customer already has a queued renewal.");
        throw error;
      }
    },

    async shiftQueued(requestId) {
      return store.transaction(async (tx) => {
        const request = await tx.getRenewal(Number(requestId));
        if (!request || !request.queuedSubscriptionId) throw httpError(400, "There is no queued plan to move.");
        if (!["awaiting_payment", "confirmed"].includes(request.status)) throw httpError(400, "Move the queued plan before it is activated.");
        const queued = await tx.getSubscription(request.queuedSubscriptionId);
        if (!queued || queued.status !== "queued") throw httpError(400, "That queued plan was already updated.");
        const basis = await basisSubscription(tx, request.customerId, request.subscriptionId);
        const startDate = renewalRules.laterDate(rules.addDays(basis.completionDate, 1), today());
        const schedule = renewalRules.queuedSchedule(request, startDate);
        if (schedule.error) throw httpError(400, schedule.error);
        const overlap = await assertNoOverlap(tx, request.customerId, schedule.value.deliveries, queued.id);
        if (overlap) throw httpError(400, overlap);
        const replaced = await tx.replaceQueuedSchedule(queued.id, schedule.value.deliveries, startDate, schedule.value.completionDate);
        if (!replaced) throw httpError(409, "That queued plan was already updated.");
        await tx.insertAudit({
          subscriptionId: queued.id,
          customerId: request.customerId,
          action: "renewal_moved",
          detail: { actor: "staff", requestId: request.id, startDate, completionDate: schedule.value.completionDate },
        });
        return presentRequest(await tx.getRenewal(request.id));
      });
    },

    async activateQueued(requestId) {
      try {
        return await store.transaction(async (tx) => {
          const request = await tx.getRenewal(Number(requestId));
          if (!request || request.status !== "confirmed" || !request.queuedSubscriptionId) {
            throw httpError(400, "Activate a queued plan only after the full payment is recorded.");
          }
          const open = await tx.findOpenSubscription(request.customerId);
          if (open) {
            throw httpError(409, "The current subscription is still active. The next plan stays queued so the meal balances are not combined.");
          }
          const queued = await tx.getSubscription(request.queuedSubscriptionId);
          if (!queued || queued.status !== "queued") throw httpError(400, "That queued plan was already updated.");
          const paid = (await tx.listPayments(queued.id)).reduce((sum, item) => sum + item.amountCents, 0);
          if (queued.paymentStatus !== "paid" || paid < queued.priceCents) {
            throw httpError(400, "Activate the next plan only after the full payment is recorded.");
          }
          const deliveries = await tx.listDeliveries(queued.id);
          const overlap = await assertNoOverlap(tx, request.customerId, deliveries, queued.id);
          if (overlap) throw httpError(400, overlap);
          const changed = await tx.markQueuedActive(queued.id);
          if (!changed) throw httpError(409, "That queued plan was already updated.");
          await tx.updateRenewal(request.id, { status: "activated" });
          await tx.insertAudit({
            subscriptionId: queued.id,
            customerId: request.customerId,
            action: "renewal_activated",
            detail: {
              actor: "staff",
              requestId: request.id,
              previousSubscriptionId: request.subscriptionId,
              purchasedMeals: queued.totalMeals,
              deliveredMeals: 0,
              remainingMeals: queued.totalMeals,
            },
          });
          return presentRequest(await tx.getRenewal(request.id));
        });
      } catch (error) {
        if (error && error.code === "ER_DUP_ENTRY") {
          throw httpError(409, "The current subscription is still active. The next plan stays queued so the meal balances are not combined.");
        }
        throw error;
      }
    },

    async cancel(requestId) {
      return store.transaction(async (tx) => {
        const request = await tx.getRenewal(Number(requestId));
        if (!request || !renewalRules.OPEN_REQUEST.includes(request.status)) {
          throw httpError(400, "That renewal request is already closed.");
        }
        if (request.queuedSubscriptionId) {
          const cancelled = await tx.markQueuedCancelled(request.queuedSubscriptionId);
          if (!cancelled) throw httpError(409, "That queued plan was already updated.");
        }
        await tx.updateRenewal(request.id, { status: "cancelled" });
        await tx.insertAudit({
          subscriptionId: request.subscriptionId,
          customerId: request.customerId,
          action: "renewal_cancelled",
          detail: { actor: "staff", requestId: request.id, queuedSubscriptionId: request.queuedSubscriptionId || null },
        });
        return presentRequest(await tx.getRenewal(request.id));
      });
    },
  };
}

module.exports = { createRenewalService, CONFIRMATION };
