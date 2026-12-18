/**
 * Additive columns for the simplified portals.
 * Server startup does not apply this file.
 */

async function columnExists(connection, table, column) {
  const [rows] = await connection.execute(
    `SELECT COUNT(*) AS total FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  return Number(rows[0].total) > 0;
}

async function applyActiveCustomerList(connection) {
  if (!(await columnExists(connection, "customers", "meal_portal"))) {
    await connection.query("ALTER TABLE customers ADD COLUMN meal_portal TINYINT NOT NULL DEFAULT 0");
  }
}

async function applySimplePortal(connection) {
  await applyActiveCustomerList(connection);
  const [tables] = await connection.query("SHOW TABLES LIKE 'meal_subscriptions'");
  if (!tables.length) throw new Error("Apply the subscription migration before the simplified portal migration.");
  const columns = [
    ["meal_subscriptions", "original_price_aed", "DECIMAL(10,2) NULL"],
    ["meal_subscriptions", "discount_aed", "DECIMAL(10,2) NOT NULL DEFAULT 0.00"],
    ["meal_subscriptions", "delivery_time", "VARCHAR(40) NULL"],
    ["meal_subscriptions", "staff_notes", "VARCHAR(500) NULL"],
  ];
  for (const [table, column, definition] of columns) {
    if (!(await columnExists(connection, table, column))) {
      await connection.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
    }
  }
  await connection.query(
    `ALTER TABLE meal_subscriptions
     MODIFY status ENUM('pending','active','paused','completed','cancelled','queued') NOT NULL DEFAULT 'pending'`
  );
  await connection.query(
    `ALTER TABLE subscription_deliveries
     MODIFY status ENUM('scheduled','preparing','ready','out','delivered','cancelled','pending','skipped') NOT NULL DEFAULT 'scheduled'`
  );
  await connection.query(
    "UPDATE subscription_deliveries SET status = 'pending' WHERE status IN ('preparing','ready','out')"
  );
  await connection.query(
    `ALTER TABLE subscription_deliveries
     MODIFY status ENUM('scheduled','pending','delivered','skipped','cancelled') NOT NULL DEFAULT 'scheduled'`
  );
  const [indexes] = await connection.execute(
    `SELECT COUNT(*) AS total FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'meal_subscriptions' AND INDEX_NAME = 'uq_one_open_subscription'`
  );
  if (Number(indexes[0].total)) {
    await connection.query("ALTER TABLE meal_subscriptions DROP INDEX uq_one_open_subscription");
  }
  if (await columnExists(connection, "meal_subscriptions", "open_slot")) {
    await connection.query("ALTER TABLE meal_subscriptions DROP COLUMN open_slot");
  }
  await connection.query(
    `ALTER TABLE meal_subscriptions
     ADD COLUMN open_slot TINYINT GENERATED ALWAYS AS (IF(status IN ('pending','active','paused'), 1, NULL)) STORED,
     ADD UNIQUE KEY uq_one_open_subscription (customer_id, open_slot)`
  );
}

module.exports = { applySimplePortal, applyActiveCustomerList };
