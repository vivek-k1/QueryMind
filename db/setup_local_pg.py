#!/usr/bin/env python3
"""Bootstrap QueryMind on a local Postgres (no Docker)."""

from __future__ import annotations

from pathlib import Path

import psycopg2
from psycopg2.extensions import ISOLATION_LEVEL_AUTOCOMMIT

ADMIN_URL = "postgresql://postgres:postgres@localhost:5432/postgres"
QM_ADMIN = "postgresql://postgres:postgres@localhost:5432/querymind"
INIT_SQL = Path(__file__).with_name("init_readonly.sql")


def main() -> int:
    conn = psycopg2.connect(ADMIN_URL)
    conn.set_isolation_level(ISOLATION_LEVEL_AUTOCOMMIT)
    cur = conn.cursor()

    cur.execute(
        """
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'querymind') THEN
            CREATE ROLE querymind LOGIN PASSWORD 'querymind_dev' CREATEDB;
          ELSE
            ALTER ROLE querymind WITH LOGIN PASSWORD 'querymind_dev' CREATEDB;
          END IF;
          IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'querymind_readonly') THEN
            CREATE ROLE querymind_readonly LOGIN PASSWORD 'readonly_dev';
          ELSE
            ALTER ROLE querymind_readonly WITH LOGIN PASSWORD 'readonly_dev';
          END IF;
        END
        $$;
        """
    )

    cur.execute("SELECT 1 FROM pg_database WHERE datname = 'querymind'")
    if not cur.fetchone():
        cur.execute("CREATE DATABASE querymind OWNER querymind")
        print("Created database querymind")
    else:
        print("Database querymind already exists")

    cur.close()
    conn.close()

    owner = psycopg2.connect(QM_ADMIN)
    owner.autocommit = True
    with owner.cursor() as ocur:
        ocur.execute(
            """
            SELECT COUNT(*) FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = 'orders'
            """
        )
        if ocur.fetchone()[0] == 0:
            sql = INIT_SQL.read_text(encoding="utf-8")
            ocur.execute(sql)
            print("Applied init_readonly.sql")
        else:
            print("Schema already present — skipping init")

        # Transfer ownership so seed can TRUNCATE/INSERT as querymind
        ocur.execute(
            """
            DO $$
            DECLARE r RECORD;
            BEGIN
              FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
                EXECUTE format('ALTER TABLE public.%I OWNER TO querymind', r.tablename);
              END LOOP;
              FOR r IN
                SELECT sequence_name FROM information_schema.sequences
                WHERE sequence_schema = 'public'
              LOOP
                EXECUTE format('ALTER SEQUENCE public.%I OWNER TO querymind', r.sequence_name);
              END LOOP;
              FOR r IN
                SELECT table_name FROM information_schema.views
                WHERE table_schema = 'public'
              LOOP
                EXECUTE format('ALTER VIEW public.%I OWNER TO querymind', r.table_name);
              END LOOP;
            END
            $$;
            """
        )
        ocur.execute("GRANT CONNECT ON DATABASE querymind TO querymind_readonly")
        ocur.execute("GRANT USAGE ON SCHEMA public TO querymind_readonly")
        ocur.execute("GRANT SELECT ON ALL TABLES IN SCHEMA public TO querymind_readonly")
        print("Ownership + grants ready")
    owner.close()
    print("Local Postgres bootstrap complete")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
