#!/usr/bin/env python3
"""Seed QueryMind PostgreSQL with a realistic 12+ month e-commerce/SaaS dataset."""

from __future__ import annotations

import argparse
import os
import random
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

import psycopg2
from psycopg2.extras import execute_batch

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://querymind:querymind_dev@localhost:5432/querymind",
)

REGIONS = [
    ("North America", "United States", "America/New_York"),
    ("Western Europe", "Germany", "Europe/Berlin"),
    ("United Kingdom", "United Kingdom", "Europe/London"),
    ("APAC", "Singapore", "Asia/Singapore"),
    ("LATAM", "Brazil", "America/Sao_Paulo"),
    ("Middle East", "UAE", "Asia/Dubai"),
    ("India", "India", "Asia/Kolkata"),
    ("Nordics", "Sweden", "Europe/Stockholm"),
]

CATEGORIES = [
    ("Analytics Suite", None),
    ("Collaboration", None),
    ("Infrastructure", None),
    ("Security", None),
    ("Add-ons", None),
    ("Dashboards", "Analytics Suite"),
    ("Reporting", "Analytics Suite"),
    ("Chat & Docs", "Collaboration"),
    ("Project Boards", "Collaboration"),
    ("Compute Credits", "Infrastructure"),
    ("Storage Plans", "Infrastructure"),
    ("SSO & IAM", "Security"),
    ("Threat Detection", "Security"),
    ("Premium Support", "Add-ons"),
    ("Training Packs", "Add-ons"),
]

PRODUCTS = [
    ("QM-DASH-STD", "QueryMind Dashboards Standard", "Dashboards", 49.00, 8.00),
    ("QM-DASH-PRO", "QueryMind Dashboards Pro", "Dashboards", 129.00, 18.00),
    ("QM-RPT-CORE", "Insight Reports Core", "Reporting", 79.00, 12.00),
    ("QM-RPT-ADV", "Insight Reports Advanced", "Reporting", 199.00, 28.00),
    ("QM-CHAT-TEAM", "Team Chat Workspace", "Chat & Docs", 39.00, 6.00),
    ("QM-DOCS-HUB", "Docs Hub", "Chat & Docs", 59.00, 9.00),
    ("QM-BOARD-PRO", "Project Boards Pro", "Project Boards", 69.00, 10.00),
    ("QM-BOARD-ENT", "Project Boards Enterprise", "Project Boards", 249.00, 35.00),
    ("QM-CPU-100", "Compute Credits 100", "Compute Credits", 100.00, 40.00),
    ("QM-CPU-500", "Compute Credits 500", "Compute Credits", 450.00, 160.00),
    ("QM-STOR-1TB", "Object Storage 1TB", "Storage Plans", 25.00, 7.00),
    ("QM-STOR-10TB", "Object Storage 10TB", "Storage Plans", 199.00, 55.00),
    ("QM-SSO", "SSO & IAM Bundle", "SSO & IAM", 149.00, 22.00),
    ("QM-THREAT", "Threat Detection Engine", "Threat Detection", 299.00, 45.00),
    ("QM-SUP-GOLD", "Premium Support Gold", "Premium Support", 499.00, 120.00),
    ("QM-TRAIN-5", "Training Pack (5 seats)", "Training Packs", 899.00, 200.00),
    ("QM-ANALYTICS-STARTER", "Analytics Suite Starter", "Analytics Suite", 99.00, 15.00),
    ("QM-COLLAB-STARTER", "Collaboration Starter", "Collaboration", 89.00, 14.00),
]

FIRST_NAMES = [
    "Ava", "Noah", "Mia", "Liam", "Zoe", "Ethan", "Iris", "Omar", "Nina", "Kai",
    "Sofia", "Leo", "Aria", "Ryan", "Elena", "Marcus", "Priya", "Diego", "Hana", "Felix",
]
LAST_NAMES = [
    "Chen", "Patel", "Nguyen", "Garcia", "Kim", "Silva", "Andersson", "Khan", "Murphy", "Rossi",
    "Nakamura", "Berg", "Costa", "Ali", "Wright", "Novak", "Hassan", "Lopez", "Park", "Singh",
]
COMPANIES = [
    "Northwind Labs", "Acme Analytics", "BrightForge", "Cedar Systems", "DeltaMetrics",
    "EchoCloud", "Flux Interop", "Grainline AI", "HarborStack", "Ionfield",
    "Jade Pipeline", "Kiteware", "LumenOps", "Meridian SaaS", "Nebula Retail",
    None, None, None,
]
PLANS = ["free", "starter", "pro", "enterprise"]
PLAN_WEIGHTS = [0.25, 0.35, 0.28, 0.12]
STATUSES = ["pending", "paid", "shipped", "delivered", "cancelled", "refunded"]
STATUS_WEIGHTS = [0.05, 0.20, 0.15, 0.48, 0.07, 0.05]
CHANNELS = ["web", "mobile", "partner", "sales"]
CHANNEL_WEIGHTS = [0.45, 0.30, 0.15, 0.10]


def connect(url: str):
    return psycopg2.connect(url)


def wipe(cur) -> None:
    cur.execute(
        """
        TRUNCATE order_items, orders, products, customers, categories, regions
        RESTART IDENTITY CASCADE
        """
    )


def seed_regions(cur) -> dict[str, int]:
    cur.executemany(
        "INSERT INTO regions (name, country, timezone) VALUES (%s, %s, %s)",
        REGIONS,
    )
    cur.execute("SELECT region_id, name FROM regions")
    return {name: rid for rid, name in cur.fetchall()}


def seed_categories(cur) -> dict[str, int]:
    parents = [(n, p) for n, p in CATEGORIES if p is None]
    children = [(n, p) for n, p in CATEGORIES if p is not None]
    cur.executemany("INSERT INTO categories (name, parent_id) VALUES (%s, NULL)", [(n,) for n, _ in parents])
    cur.execute("SELECT category_id, name FROM categories")
    ids = {name: cid for cid, name in cur.fetchall()}
    cur.executemany(
        "INSERT INTO categories (name, parent_id) VALUES (%s, %s)",
        [(n, ids[p]) for n, p in children],
    )
    cur.execute("SELECT category_id, name FROM categories")
    return {name: cid for cid, name in cur.fetchall()}


def seed_products(cur, category_ids: dict[str, int], start: date) -> list[int]:
    rows = []
    for i, (sku, name, cat, price, cost) in enumerate(PRODUCTS):
        launched = start + timedelta(days=i * 11)
        rows.append((sku, name, category_ids[cat], Decimal(str(price)), Decimal(str(cost)), True, launched))
    execute_batch(
        cur,
        """
        INSERT INTO products (sku, name, category_id, unit_price, cost, is_active, launched_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
        """,
        rows,
    )
    # Soft-sunset a couple of older SKUs mid-period for churn/decline scenarios
    cur.execute(
        "UPDATE products SET is_active = FALSE WHERE sku IN ('QM-CHAT-TEAM', 'QM-STOR-1TB')"
    )
    cur.execute("SELECT product_id FROM products ORDER BY product_id")
    return [r[0] for r in cur.fetchall()]


def seed_customers(cur, region_ids: dict[str, int], start: date, n: int = 420) -> list[tuple[int, int]]:
    region_list = list(region_ids.values())
    rows = []
    for i in range(n):
        fn = random.choice(FIRST_NAMES)
        ln = random.choice(LAST_NAMES)
        email = f"{fn.lower()}.{ln.lower()}{i}@example.com"
        region_id = random.choice(region_list)
        plan = random.choices(PLANS, weights=PLAN_WEIGHTS, k=1)[0]
        signup = start + timedelta(days=random.randint(0, 400))
        active = random.random() > 0.08
        company = random.choice(COMPANIES)
        rows.append((email, f"{fn} {ln}", region_id, plan, signup, active, company))
    execute_batch(
        cur,
        """
        INSERT INTO customers (email, full_name, region_id, plan, signup_date, is_active, company)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
        """,
        rows,
    )
    cur.execute("SELECT customer_id, region_id FROM customers ORDER BY customer_id")
    return cur.fetchall()


def seasonal_multiplier(d: date) -> float:
    """Mild seasonality + weekday effect for believable time series."""
    month_boost = {
        1: 0.85,
        2: 0.90,
        3: 1.00,
        4: 1.05,
        5: 1.08,
        6: 1.12,
        7: 0.95,
        8: 0.92,
        9: 1.10,
        10: 1.15,
        11: 1.25,
        12: 1.35,
    }[d.month]
    weekday = 0.75 if d.weekday() >= 5 else 1.0
    return month_boost * weekday


def product_trend(product_id: int, d: date, start: date) -> float:
    """Some SKUs grow, some decline — enables 'lost sales last month' queries."""
    age_months = max(0, (d.year - start.year) * 12 + (d.month - start.month))
    # Decline cohort: lower product_ids mid pack
    if product_id % 6 == 0:
        return max(0.35, 1.15 - age_months * 0.04)
    if product_id % 5 == 0:
        return 0.7 + age_months * 0.05
    return 1.0 + (0.02 if product_id % 2 == 0 else -0.01) * (age_months % 7)


def seed_orders(
    cur,
    customers: list[tuple[int, int]],
    product_ids: list[int],
    start: date,
    end: date,
) -> None:
    cur.execute("SELECT product_id, unit_price FROM products")
    price_map = {pid: float(price) for pid, price in cur.fetchall()}

    order_rows: list[tuple] = []
    item_buffer: list[tuple] = []  # (temp_order_idx, product_id, qty, unit_price)

    day = start
    order_idx = 0
    while day <= end:
        base = int(18 * seasonal_multiplier(day))
        n_orders = max(4, int(random.gauss(base, 3)))
        for _ in range(n_orders):
            cust_id, region_id = random.choice(customers)
            hour = random.randint(8, 21)
            minute = random.randint(0, 59)
            order_ts = datetime(day.year, day.month, day.day, hour, minute, tzinfo=timezone.utc)
            status = random.choices(STATUSES, weights=STATUS_WEIGHTS, k=1)[0]
            channel = random.choices(CHANNELS, weights=CHANNEL_WEIGHTS, k=1)[0]
            discount = Decimal("0")
            if random.random() < 0.18:
                discount = Decimal(str(random.choice([5, 10, 15, 20])))
            order_rows.append((cust_id, order_ts, status, region_id, channel, discount, "USD"))

            n_items = random.choices([1, 2, 3, 4], weights=[0.55, 0.28, 0.12, 0.05], k=1)[0]
            chosen = random.sample(product_ids, k=min(n_items, len(product_ids)))
            for pid in chosen:
                trend = product_trend(pid, day, start)
                # Bias quantity with trend — declining products appear less often / lower qty
                if random.random() > min(0.95, 0.55 * trend):
                    continue
                qty = max(1, int(random.choices([1, 2, 3, 5], weights=[0.55, 0.25, 0.15, 0.05], k=1)[0] * max(0.5, trend)))
                unit = Decimal(str(round(price_map[pid] * random.uniform(0.95, 1.05), 2)))
                item_buffer.append((order_idx, pid, qty, unit))
            # Ensure at least one line item
            if not any(i[0] == order_idx for i in item_buffer):
                pid = random.choice(product_ids)
                item_buffer.append((order_idx, pid, 1, Decimal(str(price_map[pid]))))
            order_idx += 1
        day += timedelta(days=1)

    execute_batch(
        cur,
        """
        INSERT INTO orders (customer_id, order_date, status, region_id, channel, discount_pct, currency)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
        """,
        order_rows,
        page_size=500,
    )
    cur.execute("SELECT order_id FROM orders ORDER BY order_id")
    order_ids = [r[0] for r in cur.fetchall()]

    item_rows = [
        (order_ids[tmp_idx], pid, qty, unit)
        for tmp_idx, pid, qty, unit in item_buffer
        if tmp_idx < len(order_ids)
    ]
    execute_batch(
        cur,
        """
        INSERT INTO order_items (order_id, product_id, quantity, unit_price)
        VALUES (%s, %s, %s, %s)
        """,
        item_rows,
        page_size=1000,
    )


def regrant_readonly(cur) -> None:
    cur.execute("GRANT SELECT ON ALL TABLES IN SCHEMA public TO querymind_readonly")
    cur.execute("GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO querymind_readonly")
    cur.execute(
        """
        REVOKE INSERT, UPDATE, DELETE, TRUNCATE
        ON ALL TABLES IN SCHEMA public FROM querymind_readonly
        """
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed QueryMind database")
    parser.add_argument("--url", default=DATABASE_URL)
    parser.add_argument("--customers", type=int, default=420)
    parser.add_argument("--months", type=int, default=14, help="Months of history ending today")
    args = parser.parse_args()

    random.seed(42)
    end = date.today()
    start = end - timedelta(days=30 * args.months)

    print(f"Connecting to {args.url.split('@')[-1]} ...")
    conn = connect(args.url)
    conn.autocommit = False
    try:
        with conn.cursor() as cur:
            print("Wiping existing data...")
            wipe(cur)
            print("Seeding regions & categories...")
            region_ids = seed_regions(cur)
            category_ids = seed_categories(cur)
            print("Seeding products...")
            product_ids = seed_products(cur, category_ids, start)
            print(f"Seeding {args.customers} customers...")
            customers = seed_customers(cur, region_ids, start, args.customers)
            print(f"Seeding orders from {start} to {end}...")
            seed_orders(cur, customers, product_ids, start, end)
            regrant_readonly(cur)

            cur.execute("SELECT COUNT(*) FROM regions")
            n_regions = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM categories")
            n_cats = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM products")
            n_products = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM customers")
            n_customers = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM orders")
            n_orders = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM order_items")
            n_items = cur.fetchone()[0]

        conn.commit()
        print("Seed complete:")
        print(f"  regions={n_regions} categories={n_cats} products={n_products}")
        print(f"  customers={n_customers} orders={n_orders} order_items={n_items}")
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    main()
