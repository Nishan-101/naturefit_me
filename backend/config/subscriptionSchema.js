/**
 * Subscription table definitions only.
 * Server startup does not run these statements.
 * Apply them with scripts/migrate-subscriptions.js against a local database.
 */

const statements = [
  `CREATE TABLE IF NOT EXISTS meal_subscriptions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    customer_id INT NOT NULL,
    plan_code VARCHAR(40) NOT NULL,
    meals_per_delivery TINYINT UNSIGNED NOT NULL,
    delivery_day_count INT UNSIGNED NOT NULL,
    total_meals INT UNSIGNED NOT NULL,
    weekdays VARCHAR(40) NOT NULL,
    start_date DATE NOT NULL,
    completion_date DATE NOT NULL,
    price_aed DECIMAL(10,2) NOT NULL,
    payment_status ENUM('pending','partial','paid') NOT NULL DEFAULT 'pending',
    status ENUM('pending','active','completed','cancelled') NOT NULL DEFAULT 'pending',
    delivered_meals INT UNSIGNED NOT NULL DEFAULT 0,
    open_slot TINYINT GENERATED ALWAYS AS (IF(status IN ('pending','active'), 1, NULL)) STORED,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_sub_customer FOREIGN KEY (customer_id) REFERENCES customers(id),
    UNIQUE KEY uq_one_open_subscription (customer_id, open_slot),
    INDEX idx_sub_customer (customer_id, status)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS subscription_payments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    subscription_id INT NOT NULL,
    amount_aed DECIMAL(10,2) NOT NULL,
    paid_on DATE NOT NULL,
    method VARCHAR(40) NOT NULL,
    reference_code VARCHAR(80) NULL,
    notes VARCHAR(500) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_pay_sub FOREIGN KEY (subscription_id) REFERENCES meal_subscriptions(id),
    INDEX idx_pay_sub (subscription_id, paid_on)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS subscription_deliveries (
    id INT AUTO_INCREMENT PRIMARY KEY,
    subscription_id INT NOT NULL,
    delivery_date DATE NOT NULL,
    meals_planned TINYINT UNSIGNED NOT NULL,
    meals_delivered TINYINT UNSIGNED NOT NULL DEFAULT 0,
    status ENUM('scheduled','delivered') NOT NULL DEFAULT 'scheduled',
    confirmed_at TIMESTAMP NULL,
    CONSTRAINT fk_del_sub FOREIGN KEY (subscription_id) REFERENCES meal_subscriptions(id),
    UNIQUE KEY uq_sub_delivery_date (subscription_id, delivery_date)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS subscription_audit (
    id INT AUTO_INCREMENT PRIMARY KEY,
    subscription_id INT NOT NULL,
    customer_id INT NOT NULL,
    action VARCHAR(40) NOT NULL,
    detail_json TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_audit_sub FOREIGN KEY (subscription_id) REFERENCES meal_subscriptions(id),
    INDEX idx_audit_sub (subscription_id, id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

module.exports = { statements };
