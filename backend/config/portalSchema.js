/**
 * Portal table definitions only.
 * Server startup does not run these statements.
 * Apply them with scripts/migrate-customer-portal.js against a local staging database.
 */

const statements = [
  `CREATE TABLE IF NOT EXISTS customer_auth (
    customer_id INT PRIMARY KEY,
    password_hash VARCHAR(255) NOT NULL,
    session_version INT NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_auth_customer FOREIGN KEY (customer_id) REFERENCES customers(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS customer_login_tokens (
    id INT AUTO_INCREMENT PRIMARY KEY,
    customer_id INT NOT NULL,
    token_hash CHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMP NOT NULL,
    used_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_token_customer FOREIGN KEY (customer_id) REFERENCES customers(id),
    INDEX idx_token_customer (customer_id, expires_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

module.exports = { statements };
