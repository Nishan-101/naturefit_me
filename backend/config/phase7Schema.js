/**
 * Phase 7 renewal tables.
 * The one-open subscription rule stays limited to pending and active plans.
 * A queued renewal uses a separate slot and does not become active by itself.
 * Server startup does not apply this file.
 */

const statements = [
  `CREATE TABLE IF NOT EXISTS renewal_requests (
    id INT AUTO_INCREMENT PRIMARY KEY,
    customer_id INT NOT NULL,
    subscription_id INT NOT NULL,
    queued_subscription_id INT NULL,
    plan_code VARCHAR(40) NOT NULL,
    meals_per_delivery TINYINT UNSIGNED NOT NULL,
    delivery_day_count INT UNSIGNED NOT NULL,
    weekdays VARCHAR(40) NOT NULL,
    notes VARCHAR(500) NULL,
    status ENUM('pending','contacted','awaiting_payment','confirmed','withdrawn','cancelled','activated') NOT NULL,
    open_request TINYINT GENERATED ALWAYS AS (IF(status IN ('pending','contacted','awaiting_payment','confirmed'), 1, NULL)) STORED,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_one_open_renewal (customer_id, open_request),
    INDEX idx_renewal_status (status, id),
    CONSTRAINT fk_renew_customer FOREIGN KEY (customer_id) REFERENCES customers(id),
    CONSTRAINT fk_renew_current FOREIGN KEY (subscription_id) REFERENCES meal_subscriptions(id),
    CONSTRAINT fk_renew_queued FOREIGN KEY (queued_subscription_id) REFERENCES meal_subscriptions(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS reminder_settings (
    id TINYINT PRIMARY KEY,
    remaining_meals TINYINT UNSIGNED NOT NULL,
    completion_days TINYINT UNSIGNED NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS reminder_dispatches (
    id INT AUTO_INCREMENT PRIMARY KEY,
    customer_id INT NOT NULL,
    subscription_id INT NOT NULL,
    kind VARCHAR(40) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_reminder_once (customer_id, subscription_id, kind),
    CONSTRAINT fk_reminder_customer FOREIGN KEY (customer_id) REFERENCES customers(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

async function columnExists(connection, table, column) {
  const [rows] = await connection.execute(
    `SELECT COUNT(*) AS total FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  return Number(rows[0].total) > 0;
}

async function applyPhase7(connection) {
  await connection.query(
    `ALTER TABLE meal_subscriptions
     MODIFY status ENUM('pending','active','completed','cancelled','queued') NOT NULL DEFAULT 'pending'`
  );
  if (!(await columnExists(connection, "meal_subscriptions", "queue_slot"))) {
    await connection.query(
      `ALTER TABLE meal_subscriptions
       ADD COLUMN queue_slot TINYINT GENERATED ALWAYS AS (IF(status = 'queued', 1, NULL)) STORED,
       ADD UNIQUE KEY uq_one_queued_subscription (customer_id, queue_slot)`
    );
  }
  for (const statement of statements) {
    await connection.query(statement);
  }
  await connection.query(
    "INSERT IGNORE INTO reminder_settings (id, remaining_meals, completion_days) VALUES (1, 4, 7)"
  );
}

module.exports = { applyPhase7 };
