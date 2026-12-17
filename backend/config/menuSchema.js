/**
 * Weekly menu tables. Server startup does not apply this file.
 * Image files stay in the frontend images folder. MySQL stores the path only.
 */

const statements = [
  `CREATE TABLE IF NOT EXISTS menu_dishes (
    id INT AUTO_INCREMENT PRIMARY KEY,
    source_key VARCHAR(80) NULL,
    name VARCHAR(150) NOT NULL,
    description VARCHAR(2000) NOT NULL,
    image_path VARCHAR(300) NULL,
    calories INT NULL,
    protein_grams INT NULL,
    carbohydrates_grams INT NULL,
    fats_grams INT NULL,
    ingredients TEXT NULL,
    allergens VARCHAR(400) NULL,
    allergen_note VARCHAR(500) NULL,
    nutrition_status ENUM('published','estimated','unavailable') NOT NULL DEFAULT 'unavailable',
    active TINYINT NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_menu_source (source_key)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS weekly_menus (
    id INT AUTO_INCREMENT PRIMARY KEY,
    week_start DATE NOT NULL,
    status ENUM('draft','published') NOT NULL DEFAULT 'draft',
    published_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_menu_week (week_start)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS menu_assignments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    menu_id INT NOT NULL,
    service_date DATE NOT NULL,
    meal_slot ENUM('breakfast','lunch','dinner','fourth') NOT NULL,
    plan_code VARCHAR(40) NOT NULL,
    customer_id INT NOT NULL DEFAULT 0,
    dish_id INT NOT NULL,
    CONSTRAINT fk_assign_menu FOREIGN KEY (menu_id) REFERENCES weekly_menus(id),
    CONSTRAINT fk_assign_dish FOREIGN KEY (dish_id) REFERENCES menu_dishes(id),
    UNIQUE KEY uq_menu_slot (menu_id, service_date, meal_slot, plan_code, customer_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS menu_requests (
    id INT AUTO_INCREMENT PRIMARY KEY,
    customer_id INT NOT NULL,
    subscription_id INT NOT NULL,
    service_date DATE NOT NULL,
    meal_slot VARCHAR(20) NOT NULL,
    note VARCHAR(500) NOT NULL,
    mentions_allergy TINYINT NOT NULL DEFAULT 0,
    status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    reviewed_at TIMESTAMP NULL,
    INDEX idx_menu_request_customer (customer_id, service_date)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

async function applyMenuSchema(connection) {
  for (const statement of statements) await connection.query(statement);
}

module.exports = { statements, applyMenuSchema };
