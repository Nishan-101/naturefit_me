const { httpError } = require("../config/session");
const rules = require("./subscriptionRules");
const { unresolvedAllergy } = require("./allergyGate");
const { PREP_STATUSES, statusLabel } = require("./kitchenRules");

function presentMoney(cents) {
  return rules.centsToAmount(cents);
}

function presentDelivery(row) {
  return {
    id: row.id,
    date: row.deliveryDate,
    mealsPlanned: row.mealsPlanned,
    mealsDelivered: row.mealsDelivered,
    status: row.status,
    statusLabel: statusLabel(row.status),
    note: row.deliveryNote || row.note || "",
  };
}

function presentPayment(row, includeNotes) {
  return {
    id: row.id,
    paidOn: row.paidOn,
    amountAed: presentMoney(row.amountCents),
    method: row.method,
    methodLabel: rules.labelFor(rules.PAYMENT_METHODS, row.method),
    reference: row.reference || "",
    ...(includeNotes ? { notes: row.notes || "" } : {}),
  };
}

function presentSubscription(row, extras) {
  const purchased = row.totalMeals;
  const delivered = row.deliveredMeals;
  return {
    id: row.id,
    customerId: row.customerId,
    planCode: row.planCode,
    planName: rules.labelFor(rules.PLANS, row.planCode),
    status: row.status,
    paymentStatus: row.paymentStatus,
    paymentStatusLabel: rules.labelFor(rules.PAYMENT_STATUSES, row.paymentStatus),
    mealsPerDelivery: row.mealsPerDelivery,
    deliveryDayCount: row.deliveryDayCount,
    weekdays: row.weekdays.map((id) => rules.labelFor(rules.WEEKDAYS, id)),
    weekdayIds: row.weekdays,
    startDate: row.startDate,
    completionDate: row.completionDate,
    priceAed: presentMoney(row.priceCents),
    purchasedMeals: purchased,
    deliveredMeals: delivered,
    remainingMeals: purchased - delivered,
    address: row.address || "",
    instructions: row.instructions || "",
    mapLink: row.mapLink || "",
    pause: extras.pause || null,
    pendingAddress: extras.pendingAddress || null,
    deliveries: (extras.deliveries || [])
      .map(presentDelivery)
      .sort((left, right) => (left.date < right.date ? -1 : left.date > right.date ? 1 : 0)),
    payments: (extras.payments || []).map((payment) => presentPayment(payment, extras.includeNotes)),
    ...(extras.includeAudit ? { audit: extras.audit || [] } : {}),
  };
}

function presentPause(pause) {
  if (!pause) return null;
  return {
    id: pause.id,
    status: pause.status,
    pauseStart: pause.pauseStart,
    resumeOn: pause.resumeOn,
    mealsMoved: (pause.moved || []).reduce((sum, item) => sum + Number(item.mealsPlanned || 0), 0),
  };
}

function presentAddressRequest(row) {
  if (!row) return null;
  return {
    id: row.id,
    address: row.address,
    instructions: row.instructions || "",
    mapLink: row.mapLink || "",
    status: row.status,
  };
}

function customerView(subscriptions) {
  return (
    subscriptions.find((item) => item.status === "active") ||
    subscriptions.find((item) => item.status === "pending") ||
    subscriptions.find((item) => item.status === "completed") ||
    null
  );
}

function createSubscriptionService(store, options = {}) {
  const now = options.now || (() => new Date());
  const today = options.today || (() => rules.dubaiDate(now()));

  async function load(tx, id) {
    const row = await tx.getSubscription(id);
    if (!row) throw httpError(404, "That subscription was not found.");
    const [payments, deliveries, audit, pauses, addresses] = await Promise.all([
      tx.listPayments(id),
      tx.listDeliveries(id),
      tx.listAudit(id),
      tx.listPauses(id),
      tx.listAddressRequests(id),
    ]);
    return {
      row,
      payments,
      deliveries,
      audit,
      openPause: pauses.find((item) => item.status === "active" || item.status === "pending") || null,
      pendingAddress: addresses.find((item) => item.status === "pending") || null,
    };
  }

  function recordExtras(loaded) {
    return {
      payments: loaded.payments,
      deliveries: loaded.deliveries,
      audit: loaded.audit,
      pause: presentPause(loaded.openPause),
      pendingAddress: presentAddressRequest(loaded.pendingAddress),
      includeNotes: true,
      includeAudit: true,
    };
  }

  async function staffRecord(id, tx) {
    const loaded = await load(tx, id);
    return presentSubscription(loaded.row, recordExtras(loaded));
  }

  async function applyPause(tx, loaded, window, actor, existingId) {
    const plan = rules.rescheduleAroundPause({
      deliveries: loaded.deliveries,
      weekdays: loaded.row.weekdays,
      pauseStart: window.pauseStart,
      resumeOn: window.resumeOn,
    });
    if (plan.error) throw httpError(400, plan.error);
    const changed = await tx.replaceScheduled(
      loaded.row.id,
      plan.movedFrom.map((item) => item.id),
      plan.added,
      plan.completionDate
    );
    if (!changed) throw httpError(409, "Those deliveries were already updated.");
    const moved = plan.added.map((item) => ({ date: item.deliveryDate, mealsPlanned: item.mealsPlanned }));
    if (existingId) await tx.updatePause(existingId, { status: "active", resumeOn: window.resumeOn, moved });
    else {
      await tx.insertPause({
        subscriptionId: loaded.row.id,
        customerId: loaded.row.customerId,
        pauseStart: window.pauseStart,
        resumeOn: window.resumeOn,
        status: "active",
        moved,
      });
    }
    await tx.insertAudit({
      subscriptionId: loaded.row.id,
      customerId: loaded.row.customerId,
      action: existingId ? "pause_approved" : "pause_applied",
      detail: {
        actor,
        pauseStart: window.pauseStart,
        resumeOn: window.resumeOn,
        mealsMoved: plan.mealsMoved,
        previousCompletionDate: loaded.row.completionDate,
        completionDate: plan.completionDate,
        purchasedMeals: loaded.row.totalMeals,
        deliveredMeals: loaded.row.deliveredMeals,
        remainingMeals: loaded.row.totalMeals - loaded.row.deliveredMeals,
      },
    });
    return staffRecord(loaded.row.id, tx);
  }

  async function resumePause(tx, pause, resumeOn, actor) {
    if (!pause || pause.status !== "active") throw httpError(400, "Resume is available after a pause is active.");
    const resumeDate = rules.parseISODate(resumeOn);
    if (!resumeDate) throw httpError(400, "Enter the resume date.");
    const currentDay = today();
    if (resumeDate < currentDay) throw httpError(400, "The resume date cannot be in the past.");
    if (resumeDate <= pause.pauseStart || resumeDate >= pause.resumeOn) {
      throw httpError(400, "Choose a resume date inside the current pause.");
    }
    const deadline = await tx.getDeadline();
    if (actor !== "staff" && resumeDate < rules.earliestOpenDate(now(), deadline, currentDay)) {
      throw httpError(400, "That date is after the Dubai change deadline. Choose a later date, or ask Nature Fit to approve it.");
    }
    const loaded = await load(tx, pause.subscriptionId);
    const plan = rules.pullPauseForward({
      deliveries: loaded.deliveries,
      weekdays: loaded.row.weekdays,
      moved: pause.moved,
      resumeOn: resumeDate,
    });
    if (plan.error) throw httpError(400, plan.error);
    const changed = await tx.replaceScheduled(
      loaded.row.id,
      plan.remove.map((item) => item.id),
      plan.added,
      plan.completionDate
    );
    if (!changed) throw httpError(409, "Those deliveries were already updated.");
    await tx.updatePause(pause.id, { status: "active", resumeOn: resumeDate, moved: plan.moved });
    await tx.insertAudit({
      subscriptionId: loaded.row.id,
      customerId: loaded.row.customerId,
      action: "pause_resumed",
      detail: {
        actor,
        pauseStart: pause.pauseStart,
        previousResumeOn: pause.resumeOn,
        resumeOn: resumeDate,
        previousCompletionDate: loaded.row.completionDate,
        completionDate: plan.completionDate,
        purchasedMeals: loaded.row.totalMeals,
        deliveredMeals: loaded.row.deliveredMeals,
        remainingMeals: loaded.row.totalMeals - loaded.row.deliveredMeals,
      },
    });
    return staffRecord(loaded.row.id, tx);
  }

  return {
    async searchCustomers(query) {
      const term = String(query || "").trim();
      if (term.length < 2 || term.length > 40) throw httpError(400, "Enter at least two characters to search.");
      return store.searchCustomers(term.replace(/[\\%_]/g, ""));
    },

    async create(body) {
      const current = today();
      const plan = rules.planInput(body, current);
      if (plan.error) throw httpError(400, plan.error);
      const customerId = Number(body && body.customerId);
      if (!Number.isInteger(customerId) || customerId <= 0) throw httpError(400, "Select a customer first.");
      let payment = null;
      if (body && body.payment) {
        const parsed = rules.paymentInput(body.payment, current);
        if (parsed.error) throw httpError(400, parsed.error);
        payment = parsed.value;
        const status = rules.statusForTotal(payment.amountCents, plan.value.priceCents, payment.status);
        if (status.error) throw httpError(400, status.error);
      }
      try {
        return await store.transaction(async (tx) => {
          const customer = await tx.findCustomer(customerId);
          if (!customer) throw httpError(404, "That customer was not found.");
          const open = await tx.findOpenSubscription(customerId);
          if (open) throw httpError(409, "This customer already has a subscription that is not finished.");
          const queued = await tx.findQueuedSubscription(customerId);
          if (queued) throw httpError(409, "This customer already has a queued renewal.");
          const id = await tx.insertSubscription({ customerId, ...plan.value, paymentStatus: payment ? payment.status : "pending" });
          await tx.insertDeliveries(id, plan.value.deliveries);
          if (payment) await tx.insertPayment(id, payment);
          await tx.insertAudit({
            subscriptionId: id,
            customerId,
            action: "created",
            detail: {
              actor: "staff",
              planCode: plan.value.planCode,
              priceAed: presentMoney(plan.value.priceCents),
              purchasedMeals: plan.value.totalMeals,
              deliveredMeals: 0,
              remainingMeals: plan.value.totalMeals,
              paymentStatus: payment ? payment.status : "pending",
              completionDate: plan.value.completionDate,
            },
          });
          if (payment) {
            await tx.insertAudit({
              subscriptionId: id,
              customerId,
              action: "payment_recorded",
              detail: {
                actor: "staff",
                amountAed: presentMoney(payment.amountCents),
                paidOn: payment.paidOn,
                method: payment.method,
                paymentStatus: payment.status,
              },
            });
          }
          return staffRecord(id, tx);
        });
      } catch (error) {
        if (error && error.code === "ER_DUP_ENTRY") {
          throw httpError(409, "This customer already has a subscription that is not finished.");
        }
        throw error;
      }
    },

    async addPayment(subscriptionId, body) {
      const id = Number(subscriptionId);
      const current = today();
      const parsed = rules.paymentInput(body, current);
      if (parsed.error) throw httpError(400, parsed.error);
      return store.transaction(async (tx) => {
        const loaded = await load(tx, id);
        if (loaded.row.status === "cancelled" || loaded.row.status === "completed") {
          throw httpError(400, "Payments can be added while the subscription is pending, active, or queued.");
        }
        await tx.insertPayment(id, parsed.value);
        const total = loaded.payments.reduce((sum, item) => sum + item.amountCents, 0) + parsed.value.amountCents;
        const status = rules.statusForTotal(total, loaded.row.priceCents, parsed.value.status);
        if (status.error) throw httpError(400, status.error);
        await tx.updatePaymentStatus(id, status.value);
        if (loaded.row.status === "queued") await tx.syncQueuedRenewal(id, status.value);
        await tx.insertAudit({
          subscriptionId: id,
          customerId: loaded.row.customerId,
          action: "payment_recorded",
          detail: {
            actor: "staff",
            amountAed: presentMoney(parsed.value.amountCents),
            paidOn: parsed.value.paidOn,
            method: parsed.value.method,
            previousPaymentStatus: loaded.row.paymentStatus,
            paymentStatus: status.value,
            priceAed: presentMoney(loaded.row.priceCents),
          },
        });
        return staffRecord(id, tx);
      });
    },

    async setPrice(subscriptionId, body) {
      const id = Number(subscriptionId);
      const priceCents = rules.toCents(body && body.priceAed);
      if (priceCents == null) throw httpError(400, "Enter the agreed price in AED.");
      return store.transaction(async (tx) => {
        const loaded = await load(tx, id);
        if (loaded.row.status !== "pending" && loaded.row.status !== "queued") {
          throw httpError(400, "The price can be changed before the subscription is activated.");
        }
        const paid = loaded.payments.reduce((sum, item) => sum + item.amountCents, 0);
        const nextStatus = paid <= 0 ? "pending" : paid >= priceCents ? "paid" : "partial";
        await tx.updatePrice(id, priceCents, nextStatus);
        await tx.insertAudit({
          subscriptionId: id,
          customerId: loaded.row.customerId,
          action: "price_changed",
          detail: {
            actor: "staff",
            previousPriceAed: presentMoney(loaded.row.priceCents),
            priceAed: presentMoney(priceCents),
            previousPaymentStatus: loaded.row.paymentStatus,
            paymentStatus: nextStatus,
          },
        });
        return staffRecord(id, tx);
      });
    },

    async activate(subscriptionId) {
      const id = Number(subscriptionId);
      return store.transaction(async (tx) => {
        const loaded = await load(tx, id);
        if (loaded.row.status !== "pending") throw httpError(400, "Only a subscription that is waiting can be activated.");
        const paid = loaded.payments.reduce((sum, item) => sum + item.amountCents, 0);
        if (loaded.row.paymentStatus !== "paid" || paid < loaded.row.priceCents) {
          throw httpError(400, "Activate the subscription only after the full payment is recorded.");
        }
        const changed = await tx.markActive(id);
        if (!changed) throw httpError(409, "This subscription was already updated.");
        await tx.insertAudit({
          subscriptionId: id,
          customerId: loaded.row.customerId,
          action: "activated",
          detail: {
            actor: "staff",
            priceAed: presentMoney(loaded.row.priceCents),
            purchasedMeals: loaded.row.totalMeals,
            deliveredMeals: loaded.row.deliveredMeals,
            remainingMeals: loaded.row.totalMeals - loaded.row.deliveredMeals,
          },
        });
        return staffRecord(id, tx);
      });
    },

    async cancel(subscriptionId) {
      const id = Number(subscriptionId);
      return store.transaction(async (tx) => {
        const loaded = await load(tx, id);
        if (loaded.row.status !== "pending" || loaded.row.deliveredMeals !== 0) {
          throw httpError(400, "Only a subscription that has not started can be cancelled.");
        }
        const changed = await tx.markCancelled(id);
        if (!changed) throw httpError(409, "This subscription was already updated.");
        await tx.insertAudit({
          subscriptionId: id,
          customerId: loaded.row.customerId,
          action: "cancelled",
          detail: { actor: "staff", priceAed: presentMoney(loaded.row.priceCents), remainingMeals: loaded.row.totalMeals },
        });
        return staffRecord(id, tx);
      });
    },

    async confirmDelivery(subscriptionId, deliveryId, body) {
      const id = Number(subscriptionId);
      const delivery = Number(deliveryId);
      return store.transaction(async (tx) => {
        const loaded = await load(tx, id);
        if (loaded.row.status !== "active") throw httpError(400, "Confirm a delivery only after the subscription is active.");
        const row = loaded.deliveries.find((item) => item.id === delivery);
        if (!row) throw httpError(404, "That delivery was not found.");
        if (row.status === "delivered") throw httpError(409, "Those meals were already deducted.");
        if (row.status === "cancelled") throw httpError(400, "A cancelled delivery is not confirmed, and meals are not deducted.");
        if (!PREP_STATUSES.includes(row.status)) throw httpError(400, "That delivery is not ready to confirm.");
        if ((await unresolvedAllergy(loaded.row.customerId, row.deliveryDate)) && !(body && body.confirmAllergenReview)) {
          throw httpError(400, "An allergy-related request is still open. Confirm only after a person reviews it.");
        }
        const changed = await tx.markDelivered(id, delivery);
        if (!changed) throw httpError(409, "Those meals were already deducted.");
        const deliveredMeals = loaded.row.deliveredMeals + row.mealsPlanned;
        const completed = deliveredMeals >= loaded.row.totalMeals;
        await tx.addDeliveredMeals(id, row.mealsPlanned, completed);
        await tx.insertAudit({
          subscriptionId: id,
          customerId: loaded.row.customerId,
          action: "delivery_confirmed",
          detail: {
            actor: "staff",
            deliveryId: delivery,
            deliveryDate: row.deliveryDate,
            mealsDeducted: row.mealsPlanned,
            purchasedMeals: loaded.row.totalMeals,
            deliveredMeals,
            remainingMeals: loaded.row.totalMeals - deliveredMeals,
          },
        });
        if (completed) {
          await tx.insertAudit({
            subscriptionId: id,
            customerId: loaded.row.customerId,
            action: "completed",
            detail: { actor: "staff", purchasedMeals: loaded.row.totalMeals, deliveredMeals, remainingMeals: 0 },
          });
        }
        return staffRecord(id, tx);
      });
    },

    async setPreparation(subscriptionId, deliveryId, body) {
      const id = Number(subscriptionId);
      const delivery = Number(deliveryId);
      const next = String((body && body.status) || "");
      if (next === "delivered") throw httpError(400, "Confirm the delivery when it arrives. Preparation status does not deduct meals.");
      if (![...PREP_STATUSES, "cancelled"].includes(next)) throw httpError(400, "Choose scheduled, preparing, ready for dispatch, out for delivery, or cancelled.");
      return store.transaction(async (tx) => {
        const loaded = await load(tx, id);
        const row = loaded.deliveries.find((item) => item.id === delivery);
        if (!row) throw httpError(404, "That delivery was not found.");
        if (row.status === "delivered") throw httpError(400, "A confirmed delivery stays in the history.");
        if (row.status === next) return staffRecord(id, tx);
        if ((next === "ready" || next === "out") && (await unresolvedAllergy(loaded.row.customerId, row.deliveryDate)) && !(body && body.confirmAllergenReview)) {
          throw httpError(400, "An allergy-related request is still open. Update this status only after a person reviews it.");
        }
        const changed = await tx.setDeliveryStatus(id, delivery, next);
        if (!changed) throw httpError(409, "That delivery was already updated.");
        await tx.insertAudit({
          subscriptionId: id,
          customerId: loaded.row.customerId,
          action: "preparation_updated",
          detail: {
            actor: "staff",
            deliveryId: delivery,
            deliveryDate: row.deliveryDate,
            from: row.status,
            to: next,
            mealsPlanned: row.mealsPlanned,
            deducted: false,
          },
        });
        return staffRecord(id, tx);
      });
    },

    async setDeliveryNote(subscriptionId, deliveryId, body) {
      const id = Number(subscriptionId);
      const delivery = Number(deliveryId);
      const note = String((body && body.note) || "").trim().slice(0, 500);
      return store.transaction(async (tx) => {
        const loaded = await load(tx, id);
        const row = loaded.deliveries.find((item) => item.id === delivery);
        if (!row) throw httpError(404, "That delivery was not found.");
        await tx.setDeliveryNote(id, delivery, note);
        await tx.insertAudit({
          subscriptionId: id,
          customerId: loaded.row.customerId,
          action: "delivery_note",
          detail: { actor: "staff", deliveryId: delivery, deliveryDate: row.deliveryDate, note },
        });
        return staffRecord(id, tx);
      });
    },

    async staffHistory(customerId) {
      const id = Number(customerId);
      if (!Number.isInteger(id) || id <= 0) throw httpError(400, "Select a customer first.");
      const rows = await store.listForCustomer(id);
      const history = [];
      for (const row of rows) {
        const [payments, deliveries, audit] = await Promise.all([
          store.listPayments(row.id),
          store.listDeliveries(row.id),
          store.listAudit(row.id),
        ]);
        history.push(presentSubscription(row, { payments, deliveries, audit, includeNotes: true, includeAudit: true }));
      }
      return history;
    },

    async customerPlan(customerId) {
      const rows = await store.listForCustomer(Number(customerId));
      const row = customerView(rows);
      if (!row) return null;
      const [payments, deliveries, pauses, addresses, deadline] = await Promise.all([
        store.listPayments(row.id),
        store.listDeliveries(row.id),
        store.listPauses(row.id),
        store.listAddressRequests(row.id),
        store.getDeadline(),
      ]);
      const openPause = pauses.find((item) => item.status === "active" || item.status === "pending") || null;
      const pendingAddress = addresses.find((item) => item.status === "pending") || null;
      const view = presentSubscription(row, {
        payments,
        deliveries,
        pause: presentPause(openPause),
        pendingAddress: presentAddressRequest(pendingAddress),
        includeNotes: false,
        includeAudit: false,
      });
      const current = today();
      view.upcoming = view.deliveries.filter((item) => PREP_STATUSES.includes(item.status) && item.date >= current);
      view.history = view.deliveries.filter((item) => item.status === "delivered" || item.status === "cancelled");
      view.calendar = view.deliveries.map((item) => ({ date: item.date, mealsPlanned: item.mealsPlanned, status: item.status }));
      view.deadline = deadline;
      return view;
    },

    async customerPause(customerId, body) {
      const window = rules.pauseWindow(body, today());
      if (window.error) throw httpError(400, window.error);
      try {
        return await store.transaction(async (tx) => {
          const row = await tx.findOpenSubscription(Number(customerId));
          if (!row || row.status !== "active") throw httpError(400, "Pause is available after the subscription is active.");
          const loaded = await load(tx, row.id);
          if (loaded.openPause) throw httpError(409, "This subscription already has a pause.");
          const deadline = await tx.getDeadline();
          if (rules.pauseIsLate(loaded.deliveries, window.value, now(), deadline)) {
            await tx.insertPause({
              subscriptionId: row.id,
              customerId: row.customerId,
              pauseStart: window.value.pauseStart,
              resumeOn: window.value.resumeOn,
              status: "pending",
              moved: [],
            });
            await tx.insertAudit({
              subscriptionId: row.id,
              customerId: row.customerId,
              action: "pause_requested",
              detail: {
                actor: "customer",
                late: true,
                pauseStart: window.value.pauseStart,
                resumeOn: window.value.resumeOn,
                purchasedMeals: row.totalMeals,
                deliveredMeals: row.deliveredMeals,
                remainingMeals: row.totalMeals - row.deliveredMeals,
              },
            });
            return staffRecord(row.id, tx);
          }
          return applyPause(tx, loaded, window.value, "customer");
        });
      } catch (error) {
        if (error && error.code === "ER_DUP_ENTRY") throw httpError(409, "This subscription already has a pause.");
        throw error;
      }
    },

    async customerResume(customerId, body) {
      return store.transaction(async (tx) => {
        const row = await tx.findOpenSubscription(Number(customerId));
        if (!row) throw httpError(404, "That subscription was not found.");
        const pause = await tx.findOpenPause(row.id);
        return resumePause(tx, pause, body && body.resumeOn, "customer");
      });
    },

    async staffResume(subscriptionId, body) {
      return store.transaction(async (tx) => {
        const loaded = await load(tx, Number(subscriptionId));
        return resumePause(tx, loaded.openPause, body && body.resumeOn, "staff");
      });
    },

    async approvePause(pauseId) {
      try {
        return await store.transaction(async (tx) => {
          const pause = await tx.getPause(Number(pauseId));
          if (!pause || pause.status !== "pending") throw httpError(400, "That pause is not waiting for approval.");
          const loaded = await load(tx, pause.subscriptionId);
          if (loaded.row.status !== "active") throw httpError(400, "Pause is available after the subscription is active.");
          return applyPause(tx, loaded, pause, "staff", pause.id);
        });
      } catch (error) {
        if (error && error.code === "ER_DUP_ENTRY") throw httpError(409, "This subscription already has a pause.");
        throw error;
      }
    },

    async rejectPause(pauseId) {
      return store.transaction(async (tx) => {
        const pause = await tx.getPause(Number(pauseId));
        if (!pause || pause.status !== "pending") throw httpError(400, "That pause is not waiting for approval.");
        await tx.updatePause(pause.id, { status: "rejected", moved: [] });
        await tx.insertAudit({
          subscriptionId: pause.subscriptionId,
          customerId: pause.customerId,
          action: "pause_rejected",
          detail: { actor: "staff", pauseStart: pause.pauseStart, resumeOn: pause.resumeOn },
        });
        return staffRecord(pause.subscriptionId, tx);
      });
    },

    async customerAddress(customerId, body) {
      const parsed = rules.addressInput(body);
      if (parsed.error) throw httpError(400, parsed.error);
      try {
        return await store.transaction(async (tx) => {
          const row = await tx.findOpenSubscription(Number(customerId));
          if (!row || row.status !== "active") throw httpError(400, "An address can be changed after the subscription is active.");
          const loaded = await load(tx, row.id);
          if (loaded.pendingAddress) throw httpError(409, "An address change is already waiting for Nature Fit.");
          const currentDay = today();
          const next = loaded.deliveries
            .filter((item) => PREP_STATUSES.includes(item.status) && item.deliveryDate >= currentDay)
            .sort((left, right) => (left.deliveryDate < right.deliveryDate ? -1 : 1))[0];
          const deadline = await tx.getDeadline();
          const late = Boolean(next) && !rules.isBeforeCutoff(now(), next.deliveryDate, deadline);
          await tx.insertAddressRequest({
            subscriptionId: row.id,
            customerId: row.customerId,
            address: parsed.value.address,
            instructions: parsed.value.instructions,
            mapLink: parsed.value.mapLink,
            status: late ? "pending" : "applied",
          });
          if (!late) await tx.updateAddress(row.id, parsed.value.address, parsed.value.instructions, parsed.value.mapLink);
          await tx.insertAudit({
            subscriptionId: row.id,
            customerId: row.customerId,
            action: late ? "address_requested" : "address_applied",
            detail: {
              actor: "customer",
              late,
              address: parsed.value.address,
              purchasedMeals: row.totalMeals,
              deliveredMeals: row.deliveredMeals,
              remainingMeals: row.totalMeals - row.deliveredMeals,
            },
          });
          return staffRecord(row.id, tx);
        });
      } catch (error) {
        if (error && error.code === "ER_DUP_ENTRY") throw httpError(409, "An address change is already waiting for Nature Fit.");
        throw error;
      }
    },

    async approveAddress(requestId) {
      return store.transaction(async (tx) => {
        const request = await tx.getAddressRequest(Number(requestId));
        if (!request || request.status !== "pending") throw httpError(400, "That address change is not waiting for approval.");
        const changed = await tx.reviewAddressRequest(request.id, "applied");
        if (!changed) throw httpError(409, "That address change was already reviewed.");
        await tx.updateAddress(request.subscriptionId, request.address, request.instructions, request.mapLink);
        await tx.insertAudit({
          subscriptionId: request.subscriptionId,
          customerId: request.customerId,
          action: "address_approved",
          detail: { actor: "staff", address: request.address },
        });
        return staffRecord(request.subscriptionId, tx);
      });
    },

    async rejectAddress(requestId) {
      return store.transaction(async (tx) => {
        const request = await tx.getAddressRequest(Number(requestId));
        if (!request || request.status !== "pending") throw httpError(400, "That address change is not waiting for approval.");
        const changed = await tx.reviewAddressRequest(request.id, "rejected");
        if (!changed) throw httpError(409, "That address change was already reviewed.");
        await tx.insertAudit({
          subscriptionId: request.subscriptionId,
          customerId: request.customerId,
          action: "address_rejected",
          detail: { actor: "staff", address: request.address },
        });
        return staffRecord(request.subscriptionId, tx);
      });
    },

    async listPauses() {
      const rows = await store.listPauseBoard();
      return rows.map((row) => ({
        ...presentPause(row),
        subscriptionId: row.subscriptionId,
        customerId: row.customerId,
        customerName: row.customerName || "",
        phone: row.phone || "",
        planName: rules.labelFor(rules.PLANS, row.planCode),
      }));
    },

    async listAddressRequests() {
      const rows = await store.listAddressBoard();
      return rows.map((row) => ({
        ...presentAddressRequest(row),
        subscriptionId: row.subscriptionId,
        customerId: row.customerId,
        customerName: row.customerName || "",
        phone: row.phone || "",
      }));
    },

    async getDeadline() {
      return { deadline: await store.getDeadline() };
    },

    async setDeadline(body) {
      const deadline = String((body && body.deadline) || "").trim().slice(0, 5);
      if (rules.deadlineMinutes(deadline) == null) throw httpError(400, "Enter the deadline as Dubai time, such as 18:00.");
      await store.transaction(async (tx) => {
        await tx.setDeadline(deadline);
      });
      return { deadline };
    },
  };
}

module.exports = { createSubscriptionService };
