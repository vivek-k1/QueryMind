-- QueryMind schema + read-only analyst role
-- Runs once on first Postgres container start.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

CREATE TABLE regions (
    region_id   SERIAL PRIMARY KEY,
    name        TEXT NOT NULL UNIQUE,
    country     TEXT NOT NULL,
    timezone    TEXT NOT NULL DEFAULT 'UTC'
);

CREATE TABLE categories (
    category_id SERIAL PRIMARY KEY,
    name        TEXT NOT NULL UNIQUE,
    parent_id   INTEGER REFERENCES categories(category_id)
);

CREATE TABLE customers (
    customer_id  SERIAL PRIMARY KEY,
    email        TEXT NOT NULL UNIQUE,
    full_name    TEXT NOT NULL,
    region_id    INTEGER NOT NULL REFERENCES regions(region_id),
    plan         TEXT NOT NULL CHECK (plan IN ('free', 'starter', 'pro', 'enterprise')),
    signup_date  DATE NOT NULL,
    is_active    BOOLEAN NOT NULL DEFAULT TRUE,
    company      TEXT
);

CREATE TABLE products (
    product_id   SERIAL PRIMARY KEY,
    sku          TEXT NOT NULL UNIQUE,
    name         TEXT NOT NULL,
    category_id  INTEGER NOT NULL REFERENCES categories(category_id),
    unit_price   NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
    cost         NUMERIC(12, 2) NOT NULL CHECK (cost >= 0),
    is_active    BOOLEAN NOT NULL DEFAULT TRUE,
    launched_at  DATE NOT NULL
);

CREATE TABLE orders (
    order_id       SERIAL PRIMARY KEY,
    customer_id    INTEGER NOT NULL REFERENCES customers(customer_id),
    order_date     TIMESTAMPTZ NOT NULL,
    status         TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'shipped', 'delivered', 'cancelled', 'refunded')),
    region_id      INTEGER NOT NULL REFERENCES regions(region_id),
    channel        TEXT NOT NULL CHECK (channel IN ('web', 'mobile', 'partner', 'sales')),
    discount_pct   NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (discount_pct >= 0 AND discount_pct <= 100),
    currency       TEXT NOT NULL DEFAULT 'USD'
);

CREATE TABLE order_items (
    order_item_id  SERIAL PRIMARY KEY,
    order_id       INTEGER NOT NULL REFERENCES orders(order_id) ON DELETE CASCADE,
    product_id     INTEGER NOT NULL REFERENCES products(product_id),
    quantity       INTEGER NOT NULL CHECK (quantity > 0),
    unit_price     NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
    line_total     NUMERIC(14, 2) GENERATED ALWAYS AS (quantity * unit_price) STORED
);

CREATE INDEX idx_customers_region ON customers(region_id);
CREATE INDEX idx_customers_signup ON customers(signup_date);
CREATE INDEX idx_products_category ON products(category_id);
CREATE INDEX idx_orders_customer ON orders(customer_id);
CREATE INDEX idx_orders_date ON orders(order_date);
CREATE INDEX idx_orders_region ON orders(region_id);
CREATE INDEX idx_orders_status ON orders(status);
CREATE INDEX idx_order_items_order ON order_items(order_id);
CREATE INDEX idx_order_items_product ON order_items(product_id);

-- ---------------------------------------------------------------------------
-- Read-only analyst role (application connects as this user)
-- ---------------------------------------------------------------------------

DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'querymind_readonly') THEN
        CREATE ROLE querymind_readonly LOGIN PASSWORD 'readonly_dev';
    END IF;
END
$$;

GRANT CONNECT ON DATABASE querymind TO querymind_readonly;
GRANT USAGE ON SCHEMA public TO querymind_readonly;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO querymind_readonly;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO querymind_readonly;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO querymind_readonly;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON SEQUENCES TO querymind_readonly;

-- Explicitly deny write / DDL privileges (role never receives INSERT/UPDATE/DELETE/TRUNCATE/DROP/ALTER)
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public FROM querymind_readonly;
REVOKE CREATE ON SCHEMA public FROM querymind_readonly;
REVOKE ALL ON SCHEMA public FROM PUBLIC;

-- Helpful views for analytics (still SELECT-only for readonly)
CREATE OR REPLACE VIEW v_order_revenue AS
SELECT
    o.order_id,
    o.order_date,
    o.status,
    o.channel,
    o.region_id,
    o.customer_id,
    SUM(oi.line_total) AS gross_revenue,
    SUM(oi.line_total) * (1 - o.discount_pct / 100.0) AS net_revenue,
    SUM(oi.quantity) AS total_units
FROM orders o
JOIN order_items oi ON oi.order_id = o.order_id
GROUP BY o.order_id, o.order_date, o.status, o.channel, o.region_id, o.customer_id, o.discount_pct;

GRANT SELECT ON v_order_revenue TO querymind_readonly;
