/**
 * Phase 6 delivery status columns.
 * Server startup does not apply this file.
 */

const extraColumns = [
  ["meal_subscriptions", "map_link", "VARCHAR(500) NULL"],
  ["address_change_requests", "map_link", "VARCHAR(500) NULL"],
  ["subscription_deliveries", "delivery_note", "VARCHAR(500) NULL"],
];

async function columnExists(connection, table, column) {
  const [rows] = await connection.execute(
    `SELECT COUNT(*) AS total FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  return Number(rows[0].total) > 0;
}

async function applyPhase6(connection) {
  await connection.query(
    `ALTER TABLE subscription_deliveries
     MODIFY status ENUM('scheduled','preparing','ready','out','delivered','cancelled') NOT NULL DEFAULT 'scheduled'`
  );
  for (const [table, column, definition] of extraColumns) {
    if (!(await columnExists(connection, table, column))) {
      await connection.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
    }
  }
  const [indexRows] = await connection.execute(
    `SELECT COUNT(*) AS total FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'subscription_deliveries' AND INDEX_NAME = 'idx_delivery_date'`
  );
  if (!Number(indexRows[0].total)) {
    await connection.query("CREATE INDEX idx_delivery_date ON subscription_deliveries (delivery_date, status)");
  }
}

module.exports = { applyPhase6 };
