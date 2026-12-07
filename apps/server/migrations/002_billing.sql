-- Subscription billing. Prices and amounts in minor units; dates are billing-calendar dates.

CREATE TABLE IF NOT EXISTS plans (
  code VARCHAR(32) NOT NULL PRIMARY KEY,
  bu VARCHAR(32) NOT NULL,
  interval_unit ENUM('MONTH', 'YEAR') NOT NULL,
  price BIGINT NOT NULL CHECK (price >= 0),
  tier TINYINT UNSIGNED NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS coupons (
  code VARCHAR(32) NOT NULL PRIMARY KEY,
  bu VARCHAR(32) NOT NULL,
  kind ENUM('PERCENT', 'FIXED') NOT NULL,
  value BIGINT NOT NULL CHECK (value > 0),
  duration_cycles TINYINT UNSIGNED NULL,
  max_redemptions INT UNSIGNED NOT NULL,
  redemptions INT UNSIGNED NOT NULL DEFAULT 0,
  CHECK (redemptions <= max_redemptions)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Account credit per customer (from downgrades); never negative.
CREATE TABLE IF NOT EXISTS customer_credit (
  customer_code VARCHAR(32) NOT NULL PRIMARY KEY,
  bu VARCHAR(32) NOT NULL,
  balance BIGINT NOT NULL DEFAULT 0 CHECK (balance >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS subscriptions (
  id CHAR(36) NOT NULL PRIMARY KEY,
  bu VARCHAR(32) NOT NULL,
  customer_code VARCHAR(32) NOT NULL,
  plan_code VARCHAR(32) NOT NULL,
  coupon_code VARCHAR(32) NULL,
  coupon_cycles_used TINYINT UNSIGNED NOT NULL DEFAULT 0,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  status ENUM('ACTIVE', 'CANCELLING', 'ENDED') NOT NULL DEFAULT 'ACTIVE',
  pending_charge BIGINT NOT NULL DEFAULT 0,
  CONSTRAINT fk_sub_plan FOREIGN KEY (plan_code) REFERENCES plans (code),
  CONSTRAINT fk_sub_coupon FOREIGN KEY (coupon_code) REFERENCES coupons (code),
  KEY idx_sub_due (status, period_end)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS plan_changes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  subscription_id CHAR(36) NOT NULL,
  from_plan VARCHAR(32) NOT NULL,
  to_plan VARCHAR(32) NOT NULL,
  change_date DATE NOT NULL,
  credit BIGINT NOT NULL,
  charge BIGINT NOT NULL,
  CONSTRAINT fk_change_sub FOREIGN KEY (subscription_id) REFERENCES subscriptions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One invoice per subscription period: the unique key makes the renewal run idempotent.
CREATE TABLE IF NOT EXISTS invoices (
  id CHAR(36) NOT NULL PRIMARY KEY,
  number VARCHAR(32) NOT NULL UNIQUE,
  bu VARCHAR(32) NOT NULL,
  subscription_id CHAR(36) NOT NULL,
  customer_code VARCHAR(32) NOT NULL,
  period_start DATE NOT NULL,
  subtotal BIGINT NOT NULL,
  discount BIGINT NOT NULL,
  credit_applied BIGINT NOT NULL,
  due BIGINT NOT NULL,
  issued_on DATE NOT NULL,
  UNIQUE KEY uq_invoice_period (subscription_id, period_start)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
