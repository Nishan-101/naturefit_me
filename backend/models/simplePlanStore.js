const { pool } = require("../config/db");

async function read(work) {
  const connection = await pool.getConnection();
  try {
    return await work(connection);
  } finally {
    connection.release();
  }
}

async function transaction(work) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function queryOne(connection, sql, params) {
  const [rows] = await connection.execute(sql, params);
  return rows[0] || null;
}

async function dashboard(connection, today) {
  const customers = await queryOne(connection, "SELECT COUNT(*) AS total FROM customers WHERE meal_portal = 1", []);
  const plans = await queryOne(
    connection,
    `SELECT
       SUM(status = 'active' AND (delivered_meals >= total_meals OR upcoming > 0)) AS activePlans,
       SUM(status = 'paused' AND (delivered_meals >= total_meals OR upcoming > 0)) AS pausedPlans,
       SUM(status = 'completed' OR (status IN ('pending','active','paused') AND delivered_meals >= total_meals)) AS completedPlans,
       SUM(status IN ('pending','active','paused') AND delivered_meals < total_meals AND upcoming = 0) AS expiredPlans
     FROM (
       SELECT s.status, s.total_meals, s.delivered_meals,
              EXISTS (
                SELECT 1 FROM subscription_deliveries d
                WHERE d.subscription_id = s.id AND d.status IN ('scheduled','pending')
              ) AS upcoming
       FROM meal_subscriptions s
       JOIN customers c ON c.id = s.customer_id AND c.meal_portal = 1
     ) plans`,
    []
  );
  const todayRow = await queryOne(
    connection,
    `SELECT COUNT(*) AS deliveries, COALESCE(SUM(d.meals_planned), 0) AS meals
     FROM subscription_deliveries d
     JOIN meal_subscriptions s ON s.id = d.subscription_id
     JOIN customers c ON c.id = s.customer_id AND c.meal_portal = 1
     WHERE d.delivery_date = ? AND d.status IN ('scheduled','pending')`,
    [today]
  );
  const [completions] = await connection.execute(
    `SELECT s.id, s.customer_id, c.full_name AS customerName, s.plan_code AS planName, s.completion_date AS completionDate
     FROM meal_subscriptions s
     JOIN customers c ON c.id = s.customer_id
     WHERE c.meal_portal = 1 AND s.status = 'active' AND s.completion_date BETWEEN ? AND DATE_ADD(?, INTERVAL 7 DAY)
     ORDER BY s.completion_date
     LIMIT 20`,
    [today, today]
  );
  const balance = await queryOne(
    connection,
    `SELECT COALESCE(SUM(GREATEST(s.price_aed - IFNULL(paid.total_paid, 0), 0)), 0) AS outstanding
     FROM meal_subscriptions s
     JOIN customers c ON c.id = s.customer_id
     LEFT JOIN (
       SELECT subscription_id, SUM(amount_aed) AS total_paid FROM subscription_payments GROUP BY subscription_id
     ) paid ON paid.subscription_id = s.id
     WHERE c.meal_portal = 1 AND s.status IN ('pending','active','paused')`,
    []
  );
  return { customers, plans, todayRow, completions, balance };
}

async function listCustomers(connection, search, status) {
  const like = `%${search}%`;
  const planStatus = ["active", "paused", "completed", "cancelled", "pending", "none", "expired"].includes(status) ? status : "";
  const [rows] = await connection.execute(
    `SELECT c.id, c.full_name, c.phone_e164, c.email,
            p.delivery_address, p.delivery_instructions, p.allergies, p.allergy_other, p.diet, p.diet_other, p.dislikes,
            s.id AS plan_id, s.plan_code, s.status AS plan_status, s.total_meals AS plan_total, s.delivered_meals AS plan_delivered,
            (SELECT COUNT(*) FROM subscription_deliveries d WHERE d.subscription_id = s.id AND d.status IN ('scheduled','pending')) AS plan_upcoming
     FROM customers c
     LEFT JOIN customer_profiles p ON p.customer_id = c.id
     LEFT JOIN meal_subscriptions s ON s.customer_id = c.id AND s.open_slot = 1
     WHERE c.meal_portal = 1
       AND (? = '' OR c.full_name LIKE ? OR c.phone_e164 LIKE ? OR c.email LIKE ?)
       AND (
         ? = ''
         OR (? = 'none' AND s.id IS NULL)
         OR (? = 'expired' AND s.status IN ('pending','active','paused') AND s.delivered_meals < s.total_meals
             AND NOT EXISTS (SELECT 1 FROM subscription_deliveries d WHERE d.subscription_id = s.id AND d.status IN ('scheduled','pending')))
         OR (? = s.status AND ? NOT IN ('none','expired') AND (
              s.delivered_meals >= s.total_meals
              OR EXISTS (SELECT 1 FROM subscription_deliveries d WHERE d.subscription_id = s.id AND d.status IN ('scheduled','pending'))
              OR s.status IN ('completed','cancelled')
            ))
       )
     ORDER BY c.created_at DESC
     LIMIT 200`,
    [search, like, like, like, planStatus, planStatus, planStatus, planStatus, planStatus]
  );
  return rows;
}

async function findCustomer(connection, id) {
  return queryOne(
    connection,
    `SELECT c.id, c.full_name, c.phone_e164, c.email,
            p.delivery_address, p.delivery_instructions, p.allergies, p.allergy_other, p.diet, p.diet_other, p.dislikes
     FROM customers c
     LEFT JOIN customer_profiles p ON p.customer_id = c.id
     WHERE c.id = ?`,
    [id]
  );
}

async function insertCustomer(connection, customer) {
  const [result] = await connection.execute(
    "INSERT INTO customers (phone_e164, full_name, email, meal_portal) VALUES (?, ?, ?, 1)",
    [customer.phone, customer.fullName, customer.email]
  );
  await connection.execute(
    `INSERT INTO customer_profiles
      (customer_id, allergies, allergy_other, diet, diet_other, dislikes, delivery_address, delivery_instructions, allergy_ack, completed)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`,
    [
      result.insertId,
      customer.allergies,
      customer.allergyOther,
      customer.diet,
      customer.dietOther,
      customer.instructions,
      customer.address,
      customer.instructions,
    ]
  );
  return result.insertId;
}

async function updateCustomer(connection, id, customer) {
  await connection.execute("UPDATE customers SET full_name = ?, phone_e164 = ?, email = ? WHERE id = ?", [
    customer.fullName,
    customer.phone,
    customer.email,
    id,
  ]);
  await connection.execute(
    `INSERT INTO customer_profiles
      (customer_id, allergies, allergy_other, diet, diet_other, dislikes, delivery_address, delivery_instructions, allergy_ack, completed)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1)
     ON DUPLICATE KEY UPDATE
      allergies = VALUES(allergies), allergy_other = VALUES(allergy_other), diet = VALUES(diet),
      diet_other = VALUES(diet_other), dislikes = VALUES(dislikes),
      delivery_address = VALUES(delivery_address), delivery_instructions = VALUES(delivery_instructions)`,
    [
      id,
      customer.allergies,
      customer.allergyOther,
      customer.diet,
      customer.dietOther,
      customer.instructions,
      customer.address,
      customer.instructions,
    ]
  );
}

async function orderCount(connection, customerId) {
  const [tables] = await connection.query("SHOW TABLES LIKE 'orders'");
  if (!tables.length) return 0;
  const row = await queryOne(connection, "SELECT COUNT(*) AS total FROM orders WHERE customer_id = ?", [customerId]);
  return Number(row.total);
}

async function inquiryCount(connection, customerId) {
  const [tables] = await connection.query("SHOW TABLES LIKE 'meal_inquiries'");
  if (!tables.length) return 0;
  const row = await queryOne(connection, "SELECT COUNT(*) AS total FROM meal_inquiries WHERE customer_id = ?", [customerId]);
  return Number(row.total);
}

async function deleteIfPresent(connection, table, sql, params) {
  const [tables] = await connection.query("SHOW TABLES LIKE ?", [table]);
  if (tables.length) await connection.execute(sql, params);
}

async function deleteCustomerGraph(connection, customerId) {
  const [plans] = await connection.execute("SELECT id FROM meal_subscriptions WHERE customer_id = ?", [customerId]);
  const ids = plans.map((row) => row.id);
  if (ids.length) {
    const marks = ids.map(() => "?").join(",");
    await connection.execute(`DELETE FROM subscription_deliveries WHERE subscription_id IN (${marks})`, ids);
    await connection.execute(`DELETE FROM subscription_payments WHERE subscription_id IN (${marks})`, ids);
    await connection.execute(`DELETE FROM subscription_audit WHERE subscription_id IN (${marks})`, ids);
    await deleteIfPresent(connection, "subscription_pauses", `DELETE FROM subscription_pauses WHERE subscription_id IN (${marks})`, ids);
    await deleteIfPresent(connection, "address_change_requests", `DELETE FROM address_change_requests WHERE subscription_id IN (${marks})`, ids);
    await deleteIfPresent(connection, "renewal_requests", `DELETE FROM renewal_requests WHERE subscription_id IN (${marks}) OR queued_subscription_id IN (${marks})`, ids.concat(ids));
    await connection.execute(`DELETE FROM meal_subscriptions WHERE id IN (${marks})`, ids);
  }
  await deleteIfPresent(connection, "reminder_dispatches", "DELETE FROM reminder_dispatches WHERE customer_id = ?", [customerId]);
  await deleteIfPresent(connection, "menu_requests", "DELETE FROM menu_requests WHERE customer_id = ?", [customerId]);
  await connection.execute("DELETE FROM customer_login_tokens WHERE customer_id = ?", [customerId]);
  await connection.execute("DELETE FROM customer_auth WHERE customer_id = ?", [customerId]);
  await connection.execute("DELETE FROM customer_profiles WHERE customer_id = ?", [customerId]);
  await connection.execute("DELETE FROM customers WHERE id = ?", [customerId]);
}

async function insertPlan(connection, customerId, plan) {
  const [result] = await connection.execute(
    `INSERT INTO meal_subscriptions
      (customer_id, plan_code, meals_per_delivery, delivery_day_count, total_meals, weekdays, start_date, completion_date,
       price_aed, original_price_aed, discount_aed, payment_status, status, delivered_meals, delivery_time, staff_notes, delivery_address)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'active', 0, ?, ?, ?)`,
    [
      customerId,
      plan.planName,
      plan.mealsPerDelivery,
      plan.purchasedDays,
      plan.totalMeals,
      plan.weekdays.join(","),
      plan.startDate,
      plan.completionDate,
      (plan.finalCents / 100).toFixed(2),
      (plan.originalCents / 100).toFixed(2),
      (plan.discountCents / 100).toFixed(2),
      plan.deliveryTime || null,
      plan.staffNotes || null,
      plan.address || null,
    ]
  );
  for (const row of plan.schedule) {
    await connection.execute(
      `INSERT INTO subscription_deliveries (subscription_id, delivery_date, meals_planned, meals_delivered, status)
       VALUES (?, ?, ?, 0, 'scheduled')`,
      [result.insertId, row.deliveryDate, row.mealsPlanned]
    );
  }
  return result.insertId;
}

async function getPlan(connection, id) {
  return queryOne(connection, "SELECT * FROM meal_subscriptions WHERE id = ? FOR UPDATE", [id]);
}

async function listDeliveries(connection, subscriptionId) {
  const [rows] = await connection.execute(
    `SELECT id, subscription_id, delivery_date, meals_planned, meals_delivered, status
     FROM subscription_deliveries WHERE subscription_id = ? ORDER BY delivery_date`,
    [subscriptionId]
  );
  return rows;
}

async function replaceFutureDeliveries(connection, subscriptionId, rows) {
  await connection.execute(
    "DELETE FROM subscription_deliveries WHERE subscription_id = ? AND status IN ('scheduled','pending')",
    [subscriptionId]
  );
  for (const row of rows) {
    await connection.execute(
      `INSERT INTO subscription_deliveries (subscription_id, delivery_date, meals_planned, meals_delivered, status)
       VALUES (?, ?, ?, 0, 'scheduled')`,
      [subscriptionId, row.deliveryDate, row.mealsPlanned]
    );
  }
}

async function lockDelivery(connection, id) {
  return queryOne(
    connection,
    `SELECT d.id, d.subscription_id, d.delivery_date, d.meals_planned, d.meals_delivered, d.status, s.delivered_meals, s.total_meals, s.status AS plan_status
     FROM subscription_deliveries d
     JOIN meal_subscriptions s ON s.id = d.subscription_id
     WHERE d.id = ? FOR UPDATE`,
    [id]
  );
}

async function saveDelivery(connection, id, mealsDelivered, status) {
  await connection.execute(
    "UPDATE subscription_deliveries SET meals_delivered = ?, status = ?, confirmed_at = IF(? = 'delivered', NOW(), confirmed_at) WHERE id = ?",
    [mealsDelivered, status, status, id]
  );
}

async function addDeliveredMeals(connection, subscriptionId, delta) {
  await connection.execute(
    "UPDATE meal_subscriptions SET delivered_meals = GREATEST(0, delivered_meals + ?) WHERE id = ?",
    [delta, subscriptionId]
  );
}

async function audit(connection, plan, action, detail) {
  await connection.execute(
    "INSERT INTO subscription_audit (subscription_id, customer_id, action, detail_json) VALUES (?, ?, ?, ?)",
    [plan.id, plan.customer_id, action, JSON.stringify(detail)]
  );
}

async function paymentsFor(connection, subscriptionId) {
  const [rows] = await connection.execute(
    "SELECT id, amount_aed, paid_on, method, reference_code, notes, created_at FROM subscription_payments WHERE subscription_id = ? ORDER BY paid_on, id",
    [subscriptionId]
  );
  return rows;
}

async function insertPayment(connection, subscriptionId, payment) {
  await connection.execute(
    "INSERT INTO subscription_payments (subscription_id, amount_aed, paid_on, method, reference_code, notes) VALUES (?, ?, ?, ?, ?, ?)",
    [subscriptionId, payment.amount, payment.paidOn, payment.method, payment.reference || null, payment.notes || null]
  );
}

async function recordPause(connection, plan, pauseStart, resumeOn) {
  const [tables] = await connection.query("SHOW TABLES LIKE 'subscription_pauses'");
  if (!tables.length) return;
  await connection.execute(
    "UPDATE subscription_pauses SET status = 'ended' WHERE subscription_id = ? AND status = 'active'",
    [plan.id]
  );
  await connection.execute(
    `INSERT INTO subscription_pauses (subscription_id, customer_id, pause_start, resume_on, status, moved_json)
     VALUES (?, ?, ?, ?, 'active', '{}')`,
    [plan.id, plan.customer_id, pauseStart, resumeOn]
  );
}

async function endPause(connection, subscriptionId) {
  const [tables] = await connection.query("SHOW TABLES LIKE 'subscription_pauses'");
  if (!tables.length) return;
  await connection.execute(
    "UPDATE subscription_pauses SET status = 'ended' WHERE subscription_id = ? AND status = 'active'",
    [subscriptionId]
  );
}

async function pausesFor(connection, subscriptionId) {
  const [tables] = await connection.query("SHOW TABLES LIKE 'subscription_pauses'");
  if (!tables.length) return [];
  const [rows] = await connection.execute(
    "SELECT pause_start, resume_on, status FROM subscription_pauses WHERE subscription_id = ? ORDER BY pause_start, id",
    [subscriptionId]
  );
  return rows;
}

async function setPaymentStatus(connection, subscriptionId, status) {
  await connection.execute("UPDATE meal_subscriptions SET payment_status = ? WHERE id = ?", [status, subscriptionId]);
}

async function deliveriesOn(connection, date) {
  const [rows] = await connection.execute(
    `SELECT d.id, d.delivery_date, d.meals_planned, d.meals_delivered, d.status,
            s.id AS plan_id, s.plan_code, s.delivery_time, s.delivery_address, s.staff_notes,
            c.full_name, c.phone_e164, p.allergies, p.diet, p.delivery_instructions
     FROM subscription_deliveries d
     JOIN meal_subscriptions s ON s.id = d.subscription_id
     JOIN customers c ON c.id = s.customer_id
     LEFT JOIN customer_profiles p ON p.customer_id = c.id
     WHERE c.meal_portal = 1 AND d.delivery_date = ? AND d.status IN ('scheduled','pending','delivered')
     ORDER BY c.full_name`,
    [date]
  );
  return rows;
}

async function plansForCustomer(connection, customerId, { includeNotes }) {
  const [rows] = await connection.execute(
    `SELECT id, customer_id, plan_code, meals_per_delivery, delivery_day_count, total_meals, weekdays, start_date,
            completion_date, price_aed, original_price_aed, discount_aed, payment_status, status, delivered_meals,
            delivery_time, delivery_address, ${includeNotes ? "staff_notes" : "NULL AS staff_notes"}
     FROM meal_subscriptions WHERE customer_id = ? ORDER BY id DESC`,
    [customerId]
  );
  return rows;
}

module.exports = {
  pool,
  read,
  transaction,
  dashboard,
  listCustomers,
  findCustomer,
  insertCustomer,
  updateCustomer,
  orderCount,
  inquiryCount,
  deleteCustomerGraph,
  insertPlan,
  getPlan,
  listDeliveries,
  replaceFutureDeliveries,
  lockDelivery,
  saveDelivery,
  addDeliveredMeals,
  audit,
  paymentsFor,
  insertPayment,
  setPaymentStatus,
  recordPause,
  endPause,
  pausesFor,
  deliveriesOn,
  plansForCustomer,
};
