const { pool } = require("../config/db");

function centsFromDb(value) {
  const text = String(value == null ? "0" : value);
  const [whole, fraction = ""] = text.split(".");
  return Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
}

function centsToDb(cents) {
  const abs = Math.abs(Number(cents) || 0);
  return `${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

function mapSubscription(row) {
  if (!row) return null;
  return {
    id: row.id,
    customerId: row.customer_id,
    planCode: row.plan_code,
    mealsPerDelivery: Number(row.meals_per_delivery),
    deliveryDayCount: Number(row.delivery_day_count),
    totalMeals: Number(row.total_meals),
    weekdays: String(row.weekdays || "").split(",").filter(Boolean),
    startDate: row.start_date,
    completionDate: row.completion_date,
    priceCents: centsFromDb(row.price_aed),
    paymentStatus: row.payment_status,
    status: row.status,
    deliveredMeals: Number(row.delivered_meals),
    address: row.delivery_address || "",
    instructions: row.delivery_instructions || "",
    mapLink: row.map_link || "",
  };
}

function mapPayment(row) {
  return {
    id: row.id,
    subscriptionId: row.subscription_id,
    amountCents: centsFromDb(row.amount_aed),
    paidOn: row.paid_on,
    method: row.method,
    reference: row.reference_code || "",
    notes: row.notes || "",
  };
}

function mapDelivery(row) {
  return {
    id: row.id,
    subscriptionId: row.subscription_id,
    deliveryDate: row.delivery_date,
    mealsPlanned: Number(row.meals_planned),
    mealsDelivered: Number(row.meals_delivered),
    status: row.status,
    deliveryNote: row.delivery_note || "",
  };
}

const SUBSCRIPTION_SELECT = `SELECT id, customer_id, plan_code, meals_per_delivery, delivery_day_count, total_meals, weekdays,
  DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date,
  DATE_FORMAT(completion_date, '%Y-%m-%d') AS completion_date,
  price_aed, payment_status, status, delivered_meals, delivery_address, delivery_instructions, map_link
  FROM meal_subscriptions`;

function bind(connection) {
  return {
    async findCustomer(id) {
      const [rows] = await connection.execute("SELECT id, full_name, phone_e164, email FROM customers WHERE id = ? LIMIT 1", [id]);
      return rows[0] || null;
    },
    async findOpenSubscription(customerId) {
      const [rows] = await connection.execute(
        `${SUBSCRIPTION_SELECT} WHERE customer_id = ? AND status IN ('pending','active') LIMIT 1 FOR UPDATE`,
        [customerId]
      );
      return mapSubscription(rows[0]);
    },
    async insertSubscription(row) {
      const [result] = await connection.execute(
        `INSERT INTO meal_subscriptions (
          customer_id, plan_code, meals_per_delivery, delivery_day_count, total_meals, weekdays,
          start_date, completion_date, price_aed, payment_status, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          row.customerId,
          row.planCode,
          row.mealsPerDelivery,
          row.deliveryDayCount,
          row.totalMeals,
          row.weekdays.join(","),
          row.startDate,
          row.completionDate,
          centsToDb(row.priceCents),
          row.paymentStatus,
          row.status === "queued" ? "queued" : "pending",
        ]
      );
      return result.insertId;
    },
    async insertDeliveries(subscriptionId, deliveries) {
      for (const delivery of deliveries) {
        await connection.execute(
          "INSERT INTO subscription_deliveries (subscription_id, delivery_date, meals_planned) VALUES (?, ?, ?)",
          [subscriptionId, delivery.deliveryDate, delivery.mealsPlanned]
        );
      }
    },
    async insertPayment(subscriptionId, payment) {
      await connection.execute(
        `INSERT INTO subscription_payments (subscription_id, amount_aed, paid_on, method, reference_code, notes)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [subscriptionId, centsToDb(payment.amountCents), payment.paidOn, payment.method, payment.reference || null, payment.notes || null]
      );
    },
    async getSubscription(id) {
      const [rows] = await connection.execute(`${SUBSCRIPTION_SELECT} WHERE id = ? LIMIT 1 FOR UPDATE`, [id]);
      return mapSubscription(rows[0]);
    },
    async listPayments(subscriptionId) {
      const [rows] = await connection.execute(
        `SELECT id, subscription_id, amount_aed, DATE_FORMAT(paid_on, '%Y-%m-%d') AS paid_on, method, reference_code, notes
         FROM subscription_payments WHERE subscription_id = ? ORDER BY paid_on, id`,
        [subscriptionId]
      );
      return rows.map(mapPayment);
    },
    async listDeliveries(subscriptionId) {
      const [rows] = await connection.execute(
        `SELECT id, subscription_id, DATE_FORMAT(delivery_date, '%Y-%m-%d') AS delivery_date, meals_planned, meals_delivered, status, delivery_note
         FROM subscription_deliveries WHERE subscription_id = ? ORDER BY delivery_date, id`,
        [subscriptionId]
      );
      return rows.map(mapDelivery);
    },
    async listAudit(subscriptionId) {
      const [rows] = await connection.execute(
        "SELECT id, action, detail_json, created_at FROM subscription_audit WHERE subscription_id = ? ORDER BY id",
        [subscriptionId]
      );
      return rows.map((row) => ({
        id: row.id,
        action: row.action,
        detail: JSON.parse(row.detail_json),
        createdAt: row.created_at,
      }));
    },
    async updatePaymentStatus(id, status) {
      await connection.execute("UPDATE meal_subscriptions SET payment_status = ? WHERE id = ?", [status, id]);
    },
    async updatePrice(id, priceCents, paymentStatus) {
      await connection.execute("UPDATE meal_subscriptions SET price_aed = ?, payment_status = ? WHERE id = ? AND status IN ('pending','queued')", [
        centsToDb(priceCents),
        paymentStatus,
        id,
      ]);
    },
    async markActive(id) {
      const [result] = await connection.execute(
        "UPDATE meal_subscriptions SET status = 'active' WHERE id = ? AND status = 'pending'",
        [id]
      );
      return result.affectedRows === 1;
    },
    async markCancelled(id) {
      const [result] = await connection.execute(
        "UPDATE meal_subscriptions SET status = 'cancelled' WHERE id = ? AND status = 'pending' AND delivered_meals = 0",
        [id]
      );
      return result.affectedRows === 1;
    },
    async markDelivered(subscriptionId, deliveryId) {
      const [result] = await connection.execute(
        `UPDATE subscription_deliveries
         SET status = 'delivered', meals_delivered = meals_planned, confirmed_at = CURRENT_TIMESTAMP
         WHERE id = ? AND subscription_id = ? AND status IN ('scheduled','preparing','ready','out')`,
        [deliveryId, subscriptionId]
      );
      return result.affectedRows === 1;
    },
    async addDeliveredMeals(subscriptionId, meals, completed) {
      await connection.execute(
        `UPDATE meal_subscriptions
         SET delivered_meals = delivered_meals + ?, status = IF(? , 'completed', status)
         WHERE id = ? AND status = 'active'`,
        [meals, completed ? 1 : 0, subscriptionId]
      );
    },
    async insertAudit(entry) {
      await connection.execute(
        "INSERT INTO subscription_audit (subscription_id, customer_id, action, detail_json) VALUES (?, ?, ?, ?)",
        [entry.subscriptionId, entry.customerId, entry.action, JSON.stringify(entry.detail)]
      );
    },
    async listPauses(subscriptionId) {
      const [rows] = await connection.execute(
        `SELECT id, subscription_id, customer_id, DATE_FORMAT(pause_start, '%Y-%m-%d') AS pause_start,
                DATE_FORMAT(resume_on, '%Y-%m-%d') AS resume_on, status, moved_json
         FROM subscription_pauses WHERE subscription_id = ? ORDER BY id`,
        [subscriptionId]
      );
      return rows.map(mapPause);
    },
    async findOpenPause(subscriptionId) {
      const [rows] = await connection.execute(
        `SELECT id, subscription_id, customer_id, DATE_FORMAT(pause_start, '%Y-%m-%d') AS pause_start,
                DATE_FORMAT(resume_on, '%Y-%m-%d') AS resume_on, status, moved_json
         FROM subscription_pauses
         WHERE subscription_id = ? AND status IN ('pending','active') LIMIT 1 FOR UPDATE`,
        [subscriptionId]
      );
      return rows[0] ? mapPause(rows[0]) : null;
    },
    async getPause(id) {
      const [rows] = await connection.execute(
        `SELECT id, subscription_id, customer_id, DATE_FORMAT(pause_start, '%Y-%m-%d') AS pause_start,
                DATE_FORMAT(resume_on, '%Y-%m-%d') AS resume_on, status, moved_json
         FROM subscription_pauses WHERE id = ? LIMIT 1 FOR UPDATE`,
        [id]
      );
      return rows[0] ? mapPause(rows[0]) : null;
    },
    async insertPause(row) {
      const [result] = await connection.execute(
        `INSERT INTO subscription_pauses (subscription_id, customer_id, pause_start, resume_on, status, moved_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [row.subscriptionId, row.customerId, row.pauseStart, row.resumeOn, row.status, JSON.stringify(row.moved || [])]
      );
      return result.insertId;
    },
    async updatePause(id, fields) {
      const current = await this.getPause(id);
      if (!current) return false;
      await connection.execute(
        "UPDATE subscription_pauses SET status = ?, resume_on = ?, moved_json = ? WHERE id = ?",
        [
          fields.status || current.status,
          fields.resumeOn || current.resumeOn,
          JSON.stringify(fields.moved || current.moved || []),
          id,
        ]
      );
      return true;
    },
    async replaceScheduled(subscriptionId, removeIds, added, completionDate) {
      for (const deliveryId of removeIds) {
        const [result] = await connection.execute(
          "DELETE FROM subscription_deliveries WHERE id = ? AND subscription_id = ? AND status = 'scheduled'",
          [deliveryId, subscriptionId]
        );
        if (result.affectedRows !== 1) return false;
      }
      for (const delivery of added) {
        await connection.execute(
          "INSERT INTO subscription_deliveries (subscription_id, delivery_date, meals_planned) VALUES (?, ?, ?)",
          [subscriptionId, delivery.deliveryDate, delivery.mealsPlanned]
        );
      }
      await connection.execute("UPDATE meal_subscriptions SET completion_date = ? WHERE id = ?", [completionDate, subscriptionId]);
      return true;
    },
    async setDeliveryStatus(subscriptionId, deliveryId, status) {
      const [result] = await connection.execute(
        `UPDATE subscription_deliveries
         SET status = ?
         WHERE id = ? AND subscription_id = ? AND status <> 'delivered'`,
        [status, deliveryId, subscriptionId]
      );
      return result.affectedRows === 1;
    },
    async setDeliveryNote(subscriptionId, deliveryId, note) {
      const [result] = await connection.execute(
        "UPDATE subscription_deliveries SET delivery_note = ? WHERE id = ? AND subscription_id = ?",
        [note || null, deliveryId, subscriptionId]
      );
      return result.affectedRows === 1;
    },
    async updateAddress(subscriptionId, address, instructions, mapLink) {
      const [result] = await connection.execute(
        "UPDATE meal_subscriptions SET delivery_address = ?, delivery_instructions = ?, map_link = ? WHERE id = ?",
        [address, instructions || null, mapLink || null, subscriptionId]
      );
      return result.affectedRows === 1;
    },
    async listAddressRequests(subscriptionId) {
      const [rows] = await connection.execute(
        `SELECT id, subscription_id, customer_id, address, instructions, map_link, status
         FROM address_change_requests WHERE subscription_id = ? ORDER BY id`,
        [subscriptionId]
      );
      return rows.map(mapAddress);
    },
    async findPendingAddress(subscriptionId) {
      const [rows] = await connection.execute(
        `SELECT id, subscription_id, customer_id, address, instructions, map_link, status
         FROM address_change_requests WHERE subscription_id = ? AND status = 'pending' LIMIT 1 FOR UPDATE`,
        [subscriptionId]
      );
      return rows[0] ? mapAddress(rows[0]) : null;
    },
    async getAddressRequest(id) {
      const [rows] = await connection.execute(
        `SELECT id, subscription_id, customer_id, address, instructions, map_link, status
         FROM address_change_requests WHERE id = ? LIMIT 1 FOR UPDATE`,
        [id]
      );
      return rows[0] ? mapAddress(rows[0]) : null;
    },
    async insertAddressRequest(row) {
      const [result] = await connection.execute(
        `INSERT INTO address_change_requests (subscription_id, customer_id, address, instructions, map_link, status)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [row.subscriptionId, row.customerId, row.address, row.instructions || null, row.mapLink || null, row.status]
      );
      return result.insertId;
    },
    async reviewAddressRequest(id, status) {
      const [result] = await connection.execute(
        "UPDATE address_change_requests SET status = ?, reviewed_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending'",
        [status, id]
      );
      return result.affectedRows === 1;
    },
    async getDeadline() {
      const [rows] = await connection.execute("SELECT change_deadline FROM delivery_settings WHERE id = 1");
      return rows[0] ? rows[0].change_deadline : "18:00";
    },
    async setDeadline(value) {
      await connection.execute(
        `INSERT INTO delivery_settings (id, change_deadline) VALUES (1, ?)
         ON DUPLICATE KEY UPDATE change_deadline = VALUES(change_deadline)`,
        [value]
      );
    },
    async findQueuedSubscription(customerId) {
      const [rows] = await connection.execute(
        `${SUBSCRIPTION_SELECT} WHERE customer_id = ? AND status = 'queued' LIMIT 1 FOR UPDATE`,
        [customerId]
      );
      return mapSubscription(rows[0]);
    },
    async listCustomerSubscriptions(customerId) {
      const [rows] = await connection.execute(`${SUBSCRIPTION_SELECT} WHERE customer_id = ? ORDER BY id FOR UPDATE`, [customerId]);
      return rows.map(mapSubscription);
    },
    async markQueuedActive(id) {
      const [result] = await connection.execute(
        "UPDATE meal_subscriptions SET status = 'active' WHERE id = ? AND status = 'queued'",
        [id]
      );
      return result.affectedRows === 1;
    },
    async markQueuedCancelled(id) {
      const [result] = await connection.execute(
        "UPDATE meal_subscriptions SET status = 'cancelled' WHERE id = ? AND status = 'queued' AND delivered_meals = 0",
        [id]
      );
      return result.affectedRows === 1;
    },
    async replaceQueuedSchedule(subscriptionId, deliveries, startDate, completionDate) {
      const [existing] = await connection.execute(
        "SELECT status FROM subscription_deliveries WHERE subscription_id = ? FOR UPDATE",
        [subscriptionId]
      );
      if (existing.some((row) => row.status !== "scheduled")) return false;
      await connection.execute("DELETE FROM subscription_deliveries WHERE subscription_id = ? AND status = 'scheduled'", [subscriptionId]);
      for (const delivery of deliveries) {
        await connection.execute(
          "INSERT INTO subscription_deliveries (subscription_id, delivery_date, meals_planned) VALUES (?, ?, ?)",
          [subscriptionId, delivery.deliveryDate, delivery.mealsPlanned]
        );
      }
      const [result] = await connection.execute(
        "UPDATE meal_subscriptions SET start_date = ?, completion_date = ? WHERE id = ? AND status = 'queued'",
        [startDate, completionDate, subscriptionId]
      );
      return result.affectedRows === 1;
    },
    async getReminderSettings() {
      const [rows] = await connection.execute("SELECT remaining_meals, completion_days FROM reminder_settings WHERE id = 1");
      return {
        remainingMeals: rows[0] ? Number(rows[0].remaining_meals) : 4,
        completionDays: rows[0] ? Number(rows[0].completion_days) : 7,
      };
    },
    async setReminderSettings(value) {
      await connection.execute(
        `INSERT INTO reminder_settings (id, remaining_meals, completion_days) VALUES (1, ?, ?)
         ON DUPLICATE KEY UPDATE remaining_meals = VALUES(remaining_meals), completion_days = VALUES(completion_days)`,
        [value.remainingMeals, value.completionDays]
      );
    },
    async insertRenewal(row) {
      const [result] = await connection.execute(
        `INSERT INTO renewal_requests (
          customer_id, subscription_id, plan_code, meals_per_delivery, delivery_day_count, weekdays, notes, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          row.customerId,
          row.subscriptionId,
          row.planCode,
          row.mealsPerDelivery,
          row.deliveryDayCount,
          row.weekdays.join(","),
          row.notes || null,
          row.status,
        ]
      );
      return result.insertId;
    },
    async findOpenRenewal(customerId) {
      const [rows] = await connection.execute(
        `${RENEWAL_SELECT} WHERE r.customer_id = ? AND r.status IN ('pending','contacted','awaiting_payment','confirmed') LIMIT 1 FOR UPDATE`,
        [customerId]
      );
      return mapRenewal(rows[0]);
    },
    async getRenewal(id) {
      const [rows] = await connection.execute(`${RENEWAL_SELECT} WHERE r.id = ? LIMIT 1 FOR UPDATE`, [id]);
      return mapRenewal(rows[0]);
    },
    async updateRenewal(id, fields) {
      if (Object.prototype.hasOwnProperty.call(fields, "queuedSubscriptionId")) {
        const [result] = await connection.execute(
          "UPDATE renewal_requests SET status = ?, queued_subscription_id = ? WHERE id = ?",
          [fields.status, fields.queuedSubscriptionId, id]
        );
        return result.affectedRows === 1;
      }
      const [result] = await connection.execute(
        "UPDATE renewal_requests SET status = ? WHERE id = ? AND status IN ('pending','contacted','awaiting_payment','confirmed')",
        [fields.status, id]
      );
      return result.affectedRows === 1;
    },
    async syncQueuedRenewal(subscriptionId, paymentStatus) {
      const next = paymentStatus === "paid" ? "confirmed" : "awaiting_payment";
      await connection.execute(
        `UPDATE renewal_requests SET status = ?
         WHERE queued_subscription_id = ? AND status IN ('awaiting_payment','confirmed')`,
        [next, subscriptionId]
      );
    },
    async claimDispatch(entry) {
      try {
        await connection.execute(
          "INSERT INTO reminder_dispatches (customer_id, subscription_id, kind) VALUES (?, ?, ?)",
          [entry.customerId, entry.subscriptionId, entry.kind]
        );
        return true;
      } catch (error) {
        if (error && error.code === "ER_DUP_ENTRY") return false;
        throw error;
      }
    },
  };
}

function mapPause(row) {
  return {
    id: row.id,
    subscriptionId: row.subscription_id,
    customerId: row.customer_id,
    pauseStart: row.pause_start,
    resumeOn: row.resume_on,
    status: row.status,
    moved: JSON.parse(row.moved_json || "[]"),
    customerName: row.full_name || "",
    phone: row.phone_e164 || "",
    planCode: row.plan_code || "",
  };
}

const RENEWAL_SELECT = `SELECT r.id, r.customer_id, r.subscription_id, r.queued_subscription_id, r.plan_code,
  r.meals_per_delivery, r.delivery_day_count, r.weekdays, r.notes, r.status,
  c.full_name, c.phone_e164, c.email
  FROM renewal_requests r
  JOIN customers c ON c.id = r.customer_id`;

function mapRenewal(row) {
  if (!row) return null;
  return {
    id: row.id,
    customerId: row.customer_id,
    subscriptionId: row.subscription_id,
    queuedSubscriptionId: row.queued_subscription_id || null,
    planCode: row.plan_code,
    mealsPerDelivery: Number(row.meals_per_delivery),
    deliveryDayCount: Number(row.delivery_day_count),
    weekdays: String(row.weekdays || "").split(",").filter(Boolean),
    notes: row.notes || "",
    status: row.status,
    customerName: row.full_name || "",
    phone: row.phone_e164 || "",
    email: row.email || "",
  };
}

function mapAddress(row) {
  return {
    id: row.id,
    subscriptionId: row.subscription_id,
    customerId: row.customer_id,
    address: row.address,
    instructions: row.instructions || "",
    mapLink: row.map_link || "",
    status: row.status,
    customerName: row.full_name || "",
    phone: row.phone_e164 || "",
  };
}

async function transaction(work) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(bind(connection));
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function searchCustomers(term) {
  const like = `%${term}%`;
  const [rows] = await pool.execute(
    `SELECT id, full_name, phone_e164, email FROM customers
     WHERE full_name LIKE ? OR phone_e164 LIKE ? OR email LIKE ?
     ORDER BY full_name LIMIT 20`,
    [like, like, like]
  );
  return rows.map((row) => ({
    id: row.id,
    fullName: row.full_name || "",
    phone: row.phone_e164,
    email: row.email || "",
  }));
}

async function listForCustomer(customerId) {
  const [rows] = await pool.execute(`${SUBSCRIPTION_SELECT} WHERE customer_id = ? ORDER BY id DESC`, [customerId]);
  return rows.map(mapSubscription);
}

async function listPayments(subscriptionId) {
  const connection = await pool.getConnection();
  try {
    return await bind(connection).listPayments(subscriptionId);
  } finally {
    connection.release();
  }
}

async function listDeliveries(subscriptionId) {
  const connection = await pool.getConnection();
  try {
    return await bind(connection).listDeliveries(subscriptionId);
  } finally {
    connection.release();
  }
}

async function listAudit(subscriptionId) {
  const connection = await pool.getConnection();
  try {
    return await bind(connection).listAudit(subscriptionId);
  } finally {
    connection.release();
  }
}

async function withBind(work) {
  const connection = await pool.getConnection();
  try {
    return await work(bind(connection));
  } finally {
    connection.release();
  }
}

async function listPauses(subscriptionId) {
  return withBind((tx) => tx.listPauses(subscriptionId));
}

async function listAddressRequests(subscriptionId) {
  return withBind((tx) => tx.listAddressRequests(subscriptionId));
}

async function getDeadline() {
  return withBind((tx) => tx.getDeadline());
}

async function listPauseBoard() {
  const [rows] = await pool.execute(
    `SELECT p.id, p.subscription_id, p.customer_id,
            DATE_FORMAT(p.pause_start, '%Y-%m-%d') AS pause_start,
            DATE_FORMAT(p.resume_on, '%Y-%m-%d') AS resume_on,
            p.status, p.moved_json, c.full_name, c.phone_e164, s.plan_code
     FROM subscription_pauses p
     JOIN customers c ON c.id = p.customer_id
     JOIN meal_subscriptions s ON s.id = p.subscription_id
     WHERE p.status IN ('pending','active')
     ORDER BY p.pause_start, p.id`
  );
  return rows.map(mapPause);
}

function parseList(value) {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function findLatestRenewal(customerId) {
  const [rows] = await pool.execute(`${RENEWAL_SELECT} WHERE r.customer_id = ? ORDER BY r.id DESC LIMIT 1`, [customerId]);
  return mapRenewal(rows[0]);
}

async function getSubscriptionRow(id) {
  const [rows] = await pool.execute(`${SUBSCRIPTION_SELECT} WHERE id = ? LIMIT 1`, [id]);
  return mapSubscription(rows[0]);
}

async function listRenewals() {
  const [rows] = await pool.execute(`${RENEWAL_SELECT} ORDER BY r.id DESC`);
  return rows.map(mapRenewal);
}

async function listReminderCandidates() {
  const [rows] = await pool.execute(
    `SELECT s.id, s.customer_id, s.status, s.total_meals, s.delivered_meals,
            DATE_FORMAT(s.completion_date, '%Y-%m-%d') AS completion_date,
            c.full_name, c.phone_e164, c.email
     FROM meal_subscriptions s
     JOIN customers c ON c.id = s.customer_id
     WHERE s.status IN ('active','completed')
     ORDER BY s.completion_date, s.id`
  );
  return rows.map((row) => ({
    id: row.id,
    customerId: row.customer_id,
    status: row.status,
    totalMeals: Number(row.total_meals),
    deliveredMeals: Number(row.delivered_meals),
    completionDate: row.completion_date,
    customerName: row.full_name || "",
    phone: row.phone_e164 || "",
    email: row.email || "",
  }));
}

async function claimDispatch(entry) {
  return withBind((tx) => tx.claimDispatch(entry));
}

async function listKitchenDay(date) {
  const [rows] = await pool.execute(
    `SELECT s.id AS subscription_id, s.customer_id, s.plan_code, s.delivery_address, s.delivery_instructions, s.map_link,
            c.full_name, c.phone_e164,
            p.allergies, p.allergy_other, p.diet, p.diet_other, p.dislikes,
            d.id AS delivery_id, DATE_FORMAT(d.delivery_date, '%Y-%m-%d') AS delivery_date,
            d.meals_planned, d.meals_delivered, d.status AS delivery_status, d.delivery_note,
            pa.status AS pause_status, DATE_FORMAT(pa.pause_start, '%Y-%m-%d') AS pause_start,
            DATE_FORMAT(pa.resume_on, '%Y-%m-%d') AS resume_on
     FROM subscription_deliveries d
     JOIN meal_subscriptions s ON s.id = d.subscription_id AND s.status = 'active'
     JOIN customers c ON c.id = s.customer_id
     LEFT JOIN customer_profiles p ON p.customer_id = s.customer_id
     LEFT JOIN subscription_pauses pa ON pa.subscription_id = s.id AND pa.status = 'active'
     WHERE d.delivery_date = ?
     ORDER BY c.full_name, d.id`,
    [date]
  );
  return rows.map((row) => ({
    subscriptionId: row.subscription_id,
    customerId: row.customer_id,
    customerName: row.full_name || "",
    phone: row.phone_e164 || "",
    planCode: row.plan_code,
    address: row.delivery_address || "",
    instructions: row.delivery_instructions || "",
    mapLink: row.map_link || "",
    allergies: parseList(row.allergies),
    allergyOther: row.allergy_other || "",
    diet: row.diet || "",
    dietOther: row.diet_other || "",
    dislikes: row.dislikes || "",
    delivery: {
      id: row.delivery_id,
      deliveryDate: row.delivery_date,
      mealsPlanned: Number(row.meals_planned),
      mealsDelivered: Number(row.meals_delivered),
      status: row.delivery_status,
      note: row.delivery_note || "",
    },
    pause: row.pause_status
      ? { status: row.pause_status, pauseStart: row.pause_start, resumeOn: row.resume_on }
      : null,
  }));
}

async function listAddressBoard() {
  const [rows] = await pool.execute(
    `SELECT a.id, a.subscription_id, a.customer_id, a.address, a.instructions, a.map_link, a.status, c.full_name, c.phone_e164
     FROM address_change_requests a
     JOIN customers c ON c.id = a.customer_id
     WHERE a.status = 'pending'
     ORDER BY a.id`
  );
  return rows.map(mapAddress);
}

module.exports = {
  transaction,
  searchCustomers,
  listForCustomer,
  listPayments,
  listDeliveries,
  listAudit,
  listPauses,
  listAddressRequests,
  getDeadline,
  listPauseBoard,
  listAddressBoard,
  listKitchenDay,
  findLatestRenewal,
  getSubscriptionRow,
  listRenewals,
  listReminderCandidates,
  claimDispatch,
  getReminderSettings: () => withBind((tx) => tx.getReminderSettings()),
};
