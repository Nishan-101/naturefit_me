/**
 * Phase 4 tables and columns.
 * Server startup does not apply this file.
 */

const statements = [
  `CREATE TABLE IF NOT EXISTS request_limits (
    bucket VARCHAR(160) NOT NULL,
    window_start DATETIME NOT NULL,
    hits INT UNSIGNED NOT NULL,
    PRIMARY KEY (bucket, window_start)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS delivery_settings (
    id TINYINT PRIMARY KEY,
    change_deadline CHAR(5) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS subscription_pauses (
    id INT AUTO_INCREMENT PRIMARY KEY,
    subscription_id INT NOT NULL,
    customer_id INT NOT NULL,
    pause_start DATE NOT NULL,
    resume_on DATE NOT NULL,
    status ENUM('pending','active','ended','rejected') NOT NULL,
    moved_json TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    open_pause TINYINT GENERATED ALWAYS AS (IF(status IN ('pending','active'), 1, NULL)) STORED,
    UNIQUE KEY uq_one_open_pause (subscription_id, open_pause),
    INDEX idx_pause_status (status, pause_start),
    CONSTRAINT fk_pause_sub FOREIGN KEY (subscription_id) REFERENCES meal_subscriptions(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS address_change_requests (
    id INT AUTO_INCREMENT PRIMARY KEY,
    subscription_id INT NOT NULL,
    customer_id INT NOT NULL,
    address VARCHAR(300) NOT NULL,
    instructions VARCHAR(500) NULL,
    status ENUM('pending','applied','rejected') NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    reviewed_at TIMESTAMP NULL,
    open_request TINYINT GENERATED ALWAYS AS (IF(status = 'pending', 1, NULL)) STORED,
    UNIQUE KEY uq_one_pending_address (subscription_id, open_request),
    CONSTRAINT fk_addr_sub FOREIGN KEY (subscription_id) REFERENCES meal_subscriptions(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

const extraColumns = [
  ["meal_subscriptions", "delivery_address", "VARCHAR(300) NULL"],
  ["meal_subscriptions", "delivery_instructions", "VARCHAR(500) NULL"],
];

async function applyPhase4(connection) {
  for (const statement of statements) {
    await connection.query(statement);
  }
  for (const [table, column, definition] of extraColumns) {
    const [rows] = await connection.execute(
      `SELECT COUNT(*) AS total FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      [table, column]
    );
    if (!Number(rows[0].total)) {
      await connection.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
    }
  }
  await connection.query("INSERT IGNORE INTO delivery_settings (id, change_deadline) VALUES (1, '18:00')");
}

module.exports = { statements, applyPhase4 };
