function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function createMemoryStore(customers) {
  const store = {
    state: {
      customers: customers.map((item) => ({ ...item })),
      subscriptions: [],
      payments: [],
      deliveries: [],
      audits: [],
      pauses: [],
      addresses: [],
      deadline: "18:00",
      renewals: [],
      reminderSettings: { remainingMeals: 4, completionDays: 7 },
      dispatches: [],
      nextRenewal: 1,
      nextSub: 1,
      nextPay: 1,
      nextDel: 1,
      nextAudit: 1,
      nextPause: 1,
      nextAddress: 1,
    },
  };

  function tx() {
    const state = () => store.state;
    return {
      async findCustomer(id) {
        return state().customers.find((item) => item.id === Number(id)) || null;
      },
      async findOpenSubscription(customerId) {
        return state().subscriptions.find((item) => item.customerId === Number(customerId) && (item.status === "pending" || item.status === "active")) || null;
      },
      async insertSubscription(row) {
        const id = state().nextSub++;
        state().subscriptions.push({
          id,
          customerId: row.customerId,
          planCode: row.planCode,
          mealsPerDelivery: row.mealsPerDelivery,
          deliveryDayCount: row.deliveryDayCount,
          totalMeals: row.totalMeals,
          weekdays: row.weekdays.slice(),
          startDate: row.startDate,
          completionDate: row.completionDate,
          priceCents: row.priceCents,
          paymentStatus: row.paymentStatus,
          deliveredMeals: 0,
          address: "",
          instructions: "",
          mapLink: "",
          status: row.status === "queued" ? "queued" : "pending",
        });
        return id;
      },
      async insertDeliveries(subscriptionId, deliveries) {
        deliveries.forEach((delivery) => {
          state().deliveries.push({
            id: state().nextDel++,
            subscriptionId,
            deliveryDate: delivery.deliveryDate,
            mealsPlanned: delivery.mealsPlanned,
            mealsDelivered: 0,
            status: "scheduled",
            deliveryNote: "",
          });
        });
      },
      async insertPayment(subscriptionId, payment) {
        state().payments.push({
          id: state().nextPay++,
          subscriptionId,
          amountCents: payment.amountCents,
          paidOn: payment.paidOn,
          method: payment.method,
          reference: payment.reference || "",
          notes: payment.notes || "",
        });
      },
      async getSubscription(id) {
        return state().subscriptions.find((item) => item.id === Number(id)) || null;
      },
      async listPayments(subscriptionId) {
        return state().payments.filter((item) => item.subscriptionId === Number(subscriptionId));
      },
      async listDeliveries(subscriptionId) {
        return state().deliveries.filter((item) => item.subscriptionId === Number(subscriptionId));
      },
      async listAudit(subscriptionId) {
        return state().audits.filter((item) => item.subscriptionId === Number(subscriptionId));
      },
      async updatePaymentStatus(id, status) {
        const row = state().subscriptions.find((item) => item.id === Number(id));
        if (row) row.paymentStatus = status;
      },
      async updatePrice(id, priceCents, paymentStatus) {
        const row = state().subscriptions.find((item) => item.id === Number(id) && (item.status === "pending" || item.status === "queued"));
        if (!row) return;
        row.priceCents = priceCents;
        row.paymentStatus = paymentStatus;
      },
      async markActive(id) {
        const row = state().subscriptions.find((item) => item.id === Number(id) && item.status === "pending");
        if (!row) return false;
        row.status = "active";
        return true;
      },
      async markCancelled(id) {
        const row = state().subscriptions.find((item) => item.id === Number(id) && item.status === "pending" && item.deliveredMeals === 0);
        if (!row) return false;
        row.status = "cancelled";
        return true;
      },
      async markDelivered(subscriptionId, deliveryId) {
        const open = ["scheduled", "preparing", "ready", "out"];
        const row = state().deliveries.find(
          (item) => item.id === Number(deliveryId) && item.subscriptionId === Number(subscriptionId) && open.includes(item.status)
        );
        if (!row) return false;
        row.status = "delivered";
        row.mealsDelivered = row.mealsPlanned;
        return true;
      },
      async setDeliveryStatus(subscriptionId, deliveryId, status) {
        const row = state().deliveries.find((item) => item.id === Number(deliveryId) && item.subscriptionId === Number(subscriptionId));
        if (!row || row.status === "delivered") return false;
        row.status = status;
        return true;
      },
      async setDeliveryNote(subscriptionId, deliveryId, note) {
        const row = state().deliveries.find((item) => item.id === Number(deliveryId) && item.subscriptionId === Number(subscriptionId));
        if (!row) return false;
        row.deliveryNote = note || "";
        return true;
      },
      async addDeliveredMeals(subscriptionId, meals, completed) {
        const row = state().subscriptions.find((item) => item.id === Number(subscriptionId) && item.status === "active");
        if (!row) return;
        row.deliveredMeals += meals;
        if (completed) row.status = "completed";
      },
      async insertAudit(entry) {
        state().audits.push({
          id: state().nextAudit++,
          subscriptionId: entry.subscriptionId,
          customerId: entry.customerId,
          action: entry.action,
          detail: entry.detail,
        });
      },
      async listPauses(subscriptionId) {
        return state().pauses.filter((item) => item.subscriptionId === Number(subscriptionId));
      },
      async findOpenPause(subscriptionId) {
        return (
          state().pauses.find(
            (item) => item.subscriptionId === Number(subscriptionId) && (item.status === "pending" || item.status === "active")
          ) || null
        );
      },
      async getPause(id) {
        return state().pauses.find((item) => item.id === Number(id)) || null;
      },
      async insertPause(row) {
        const open = state().pauses.find(
          (item) => item.subscriptionId === row.subscriptionId && (item.status === "pending" || item.status === "active")
        );
        if (open) {
          const error = new Error("duplicate pause");
          error.code = "ER_DUP_ENTRY";
          throw error;
        }
        const id = state().nextPause++;
        state().pauses.push({
          id,
          subscriptionId: row.subscriptionId,
          customerId: row.customerId,
          pauseStart: row.pauseStart,
          resumeOn: row.resumeOn,
          status: row.status,
          moved: (row.moved || []).map((item) => ({ date: item.date, mealsPlanned: item.mealsPlanned })),
        });
        return id;
      },
      async updatePause(id, fields) {
        const row = state().pauses.find((item) => item.id === Number(id));
        if (!row) return false;
        if (fields.status) row.status = fields.status;
        if (fields.resumeOn) row.resumeOn = fields.resumeOn;
        if (fields.moved) row.moved = fields.moved.map((item) => ({ date: item.date, mealsPlanned: item.mealsPlanned }));
        return true;
      },
      async replaceScheduled(subscriptionId, removeIds, added, completionDate) {
        const ids = new Set(removeIds.map(Number));
        const existing = state().deliveries.filter((item) => ids.has(item.id));
        if (
          existing.length !== ids.size ||
          existing.some((item) => item.status !== "scheduled" || item.subscriptionId !== Number(subscriptionId))
        ) {
          return false;
        }
        state().deliveries = state().deliveries.filter((item) => !ids.has(item.id));
        added.forEach((delivery) => {
          state().deliveries.push({
            id: state().nextDel++,
            subscriptionId: Number(subscriptionId),
            deliveryDate: delivery.deliveryDate,
            mealsPlanned: delivery.mealsPlanned,
            mealsDelivered: 0,
            status: "scheduled",
            deliveryNote: "",
          });
        });
        const subscription = state().subscriptions.find((item) => item.id === Number(subscriptionId));
        if (subscription) subscription.completionDate = completionDate;
        return true;
      },
      async updateAddress(subscriptionId, address, instructions, mapLink) {
        const row = state().subscriptions.find((item) => item.id === Number(subscriptionId));
        if (!row) return false;
        row.address = address;
        row.instructions = instructions;
        row.mapLink = mapLink || "";
        return true;
      },
      async listAddressRequests(subscriptionId) {
        return state().addresses.filter((item) => item.subscriptionId === Number(subscriptionId));
      },
      async findPendingAddress(subscriptionId) {
        return state().addresses.find((item) => item.subscriptionId === Number(subscriptionId) && item.status === "pending") || null;
      },
      async getAddressRequest(id) {
        return state().addresses.find((item) => item.id === Number(id)) || null;
      },
      async insertAddressRequest(row) {
        const open = state().addresses.find((item) => item.subscriptionId === row.subscriptionId && item.status === "pending");
        if (open) {
          const error = new Error("duplicate address request");
          error.code = "ER_DUP_ENTRY";
          throw error;
        }
        const id = state().nextAddress++;
        state().addresses.push({
          id,
          subscriptionId: row.subscriptionId,
          customerId: row.customerId,
          address: row.address,
          instructions: row.instructions || "",
          mapLink: row.mapLink || "",
          status: row.status,
        });
        return id;
      },
      async reviewAddressRequest(id, status) {
        const row = state().addresses.find((item) => item.id === Number(id) && item.status === "pending");
        if (!row) return false;
        row.status = status;
        return true;
      },
      async getDeadline() {
        return state().deadline;
      },
      async setDeadline(value) {
        state().deadline = value;
      },
      async findQueuedSubscription(customerId) {
        return state().subscriptions.find((item) => item.customerId === Number(customerId) && item.status === "queued") || null;
      },
      async listCustomerSubscriptions(customerId) {
        return state().subscriptions.filter((item) => item.customerId === Number(customerId));
      },
      async markQueuedActive(id) {
        const row = state().subscriptions.find((item) => item.id === Number(id) && item.status === "queued");
        if (!row) return false;
        const open = state().subscriptions.find(
          (item) => item.customerId === row.customerId && item.id !== row.id && (item.status === "pending" || item.status === "active")
        );
        if (open) {
          const error = new Error("duplicate subscription");
          error.code = "ER_DUP_ENTRY";
          throw error;
        }
        row.status = "active";
        return true;
      },
      async markQueuedCancelled(id) {
        const row = state().subscriptions.find((item) => item.id === Number(id) && item.status === "queued" && item.deliveredMeals === 0);
        if (!row) return false;
        row.status = "cancelled";
        return true;
      },
      async replaceQueuedSchedule(subscriptionId, deliveries, startDate, completionDate) {
        const rows = state().deliveries.filter((item) => item.subscriptionId === Number(subscriptionId));
        if (rows.some((item) => item.status !== "scheduled")) return false;
        state().deliveries = state().deliveries.filter((item) => item.subscriptionId !== Number(subscriptionId));
        deliveries.forEach((delivery) => {
          state().deliveries.push({
            id: state().nextDel++,
            subscriptionId: Number(subscriptionId),
            deliveryDate: delivery.deliveryDate,
            mealsPlanned: delivery.mealsPlanned,
            mealsDelivered: 0,
            status: "scheduled",
            deliveryNote: "",
          });
        });
        const subscription = state().subscriptions.find((item) => item.id === Number(subscriptionId) && item.status === "queued");
        if (!subscription) return false;
        subscription.startDate = startDate;
        subscription.completionDate = completionDate;
        return true;
      },
      async getReminderSettings() {
        return { ...state().reminderSettings };
      },
      async setReminderSettings(value) {
        state().reminderSettings = { remainingMeals: value.remainingMeals, completionDays: value.completionDays };
      },
      async insertRenewal(row) {
        const open = state().renewals.find(
          (item) => item.customerId === row.customerId && ["pending", "contacted", "awaiting_payment", "confirmed"].includes(item.status)
        );
        if (open) {
          const error = new Error("duplicate renewal");
          error.code = "ER_DUP_ENTRY";
          throw error;
        }
        const customer = state().customers.find((item) => item.id === row.customerId) || {};
        const id = state().nextRenewal++;
        state().renewals.push({
          id,
          customerId: row.customerId,
          subscriptionId: row.subscriptionId,
          queuedSubscriptionId: null,
          planCode: row.planCode,
          mealsPerDelivery: row.mealsPerDelivery,
          deliveryDayCount: row.deliveryDayCount,
          weekdays: row.weekdays.slice(),
          notes: row.notes || "",
          status: row.status,
          customerName: customer.fullName || "",
          phone: customer.phone || "",
          email: customer.email || "",
        });
        return id;
      },
      async findOpenRenewal(customerId) {
        return (
          state().renewals.find(
            (item) => item.customerId === Number(customerId) && ["pending", "contacted", "awaiting_payment", "confirmed"].includes(item.status)
          ) || null
        );
      },
      async getRenewal(id) {
        return state().renewals.find((item) => item.id === Number(id)) || null;
      },
      async updateRenewal(id, fields) {
        const row = state().renewals.find((item) => item.id === Number(id));
        if (!row) return false;
        if (!Object.prototype.hasOwnProperty.call(fields, "queuedSubscriptionId")) {
          if (!["pending", "contacted", "awaiting_payment", "confirmed"].includes(row.status)) return false;
        }
        row.status = fields.status;
        if (Object.prototype.hasOwnProperty.call(fields, "queuedSubscriptionId")) row.queuedSubscriptionId = fields.queuedSubscriptionId;
        return true;
      },
      async syncQueuedRenewal(subscriptionId, paymentStatus) {
        const row = state().renewals.find(
          (item) => item.queuedSubscriptionId === Number(subscriptionId) && ["awaiting_payment", "confirmed"].includes(item.status)
        );
        if (!row) return;
        row.status = paymentStatus === "paid" ? "confirmed" : "awaiting_payment";
      },
      async claimDispatch(entry) {
        const existing = state().dispatches.find(
          (item) => item.customerId === entry.customerId && item.subscriptionId === entry.subscriptionId && item.kind === entry.kind
        );
        if (existing) return false;
        state().dispatches.push({ customerId: entry.customerId, subscriptionId: entry.subscriptionId, kind: entry.kind });
        return true;
      },
    };
  }

  function customerName(id) {
    const customer = store.state.customers.find((item) => item.id === Number(id));
    return customer || { fullName: "", phone: "" };
  }

  return {
    async transaction(work) {
      const snapshot = clone(store.state);
      try {
        return await work(tx());
      } catch (error) {
        store.state = snapshot;
        throw error;
      }
    },
    async searchCustomers(term) {
      const needle = term.toLowerCase();
      return store.state.customers
        .filter((item) => `${item.fullName} ${item.phone} ${item.email}`.toLowerCase().includes(needle))
        .map((item) => ({ id: item.id, fullName: item.fullName, phone: item.phone, email: item.email }));
    },
    async listForCustomer(customerId) {
      return store.state.subscriptions.filter((item) => item.customerId === Number(customerId)).slice().reverse();
    },
    async listPayments(subscriptionId) {
      return tx().listPayments(subscriptionId);
    },
    async listDeliveries(subscriptionId) {
      return tx().listDeliveries(subscriptionId);
    },
    async listAudit(subscriptionId) {
      return tx().listAudit(subscriptionId);
    },
    async listPauses(subscriptionId) {
      return tx().listPauses(subscriptionId);
    },
    async listAddressRequests(subscriptionId) {
      return tx().listAddressRequests(subscriptionId);
    },
    async getDeadline() {
      return tx().getDeadline();
    },
    async listPauseBoard() {
      return store.state.pauses
        .filter((item) => item.status === "pending" || item.status === "active")
        .map((item) => {
          const customer = customerName(item.customerId);
          const subscription = store.state.subscriptions.find((row) => row.id === item.subscriptionId);
          return {
            ...item,
            customerName: customer.fullName,
            phone: customer.phone,
            planCode: subscription ? subscription.planCode : "",
          };
        });
    },
    async listAddressBoard() {
      return store.state.addresses
        .filter((item) => item.status === "pending")
        .map((item) => {
          const customer = customerName(item.customerId);
          return { ...item, customerName: customer.fullName, phone: customer.phone };
        });
    },
    async findLatestRenewal(customerId) {
      const rows = store.state.renewals.filter((item) => item.customerId === Number(customerId));
      return rows.length ? rows[rows.length - 1] : null;
    },
    async getSubscriptionRow(id) {
      return store.state.subscriptions.find((item) => item.id === Number(id)) || null;
    },
    async listRenewals() {
      return store.state.renewals.map((item) => ({ ...item }));
    },
    async listReminderCandidates() {
      return store.state.subscriptions
        .filter((item) => item.status === "active" || item.status === "completed")
        .map((item) => {
          const customer = customerName(item.customerId);
          return {
            id: item.id,
            customerId: item.customerId,
            status: item.status,
            totalMeals: item.totalMeals,
            deliveredMeals: item.deliveredMeals,
            completionDate: item.completionDate,
            customerName: customer.fullName,
            phone: customer.phone,
            email: customer.email || "",
          };
        });
    },
    async getReminderSettings() {
      return { ...store.state.reminderSettings };
    },
    async claimDispatch(entry) {
      return tx().claimDispatch(entry);
    },
  };
}

module.exports = { createMemoryStore };
