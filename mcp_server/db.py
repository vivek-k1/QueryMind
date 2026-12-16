"""PostgreSQL helpers for the read-only MCP server."""

from __future__ import annotations

import json
import os
from contextlib import contextmanager
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Generator
from uuid import UUID

import psycopg2
import psycopg2.extras
from psycopg2.extensions import connection as PgConnection

DEFAULT_URL = "postgresql://querymind_readonly:readonly_dev@localhost:5432/querymind"


def get_database_url() -> str:
    return os.getenv("READONLY_DATABASE_URL", DEFAULT_URL)


def get_statement_timeout_ms() -> int:
    return int(os.getenv("STATEMENT_TIMEOUT_MS", "10000"))


def get_default_limit() -> int:
    return int(os.getenv("DEFAULT_QUERY_LIMIT", "500"))


def json_safe(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, memoryview):
        return bytes(value).hex()
    if isinstance(value, bytes):
        return value.hex()
    return value


@contextmanager
def get_connection() -> Generator[PgConnection, None, None]:
    conn = psycopg2.connect(get_database_url())
    try:
        with conn.cursor() as cur:
            cur.execute(f"SET statement_timeout = {get_statement_timeout_ms()}")
            cur.execute("SET default_transaction_read_only = on")
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def list_tables() -> list[dict[str, Any]]:
    sql = """
    SELECT
        c.relname AS table_name,
        COALESCE(s.n_live_tup, 0)::bigint AS row_count,
        obj_description(c.oid) AS comment
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p', 'v')
      AND c.relname NOT LIKE 'pg_%'
    ORDER BY c.relname
    """
    with get_connection() as conn:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(sql)
            rows = cur.fetchall()
    return [
        {
            "table_name": r["table_name"],
            "row_count": int(r["row_count"] or 0),
            "comment": r["comment"],
        }
        for r in rows
    ]


def get_table_schema(table_name: str) -> dict[str, Any]:
    if not re_safe_ident(table_name):
        raise ValueError(f"Invalid table name: {table_name}")

    with get_connection() as conn:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                """
                SELECT 1
                FROM information_schema.tables
                WHERE table_schema = 'public' AND table_name = %s
                """,
                (table_name,),
            )
            if not cur.fetchone():
                raise ValueError(f"Table not found: {table_name}")

            cur.execute(
                """
                SELECT
                    column_name,
                    data_type,
                    udt_name,
                    is_nullable,
                    column_default,
                    character_maximum_length,
                    numeric_precision,
                    numeric_scale,
                    ordinal_position
                FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = %s
                ORDER BY ordinal_position
                """,
                (table_name,),
            )
            columns = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT
                    tc.constraint_name,
                    kcu.column_name,
                    ccu.table_name AS foreign_table,
                    ccu.column_name AS foreign_column
                FROM information_schema.table_constraints AS tc
                JOIN information_schema.key_column_usage AS kcu
                  ON tc.constraint_name = kcu.constraint_name
                 AND tc.table_schema = kcu.table_schema
                JOIN information_schema.constraint_column_usage AS ccu
                  ON ccu.constraint_name = tc.constraint_name
                 AND ccu.table_schema = tc.table_schema
                WHERE tc.constraint_type = 'FOREIGN KEY'
                  AND tc.table_schema = 'public'
                  AND tc.table_name = %s
                ORDER BY tc.constraint_name, kcu.ordinal_position
                """,
                (table_name,),
            )
            foreign_keys = [dict(r) for r in cur.fetchall()]

            cur.execute(
                f'SELECT * FROM "{table_name}" LIMIT 3'
            )
            sample_rows = [
                {k: json_safe(v) for k, v in dict(r).items()} for r in cur.fetchall()
            ]

    return {
        "table_name": table_name,
        "columns": columns,
        "foreign_keys": foreign_keys,
        "sample_rows": sample_rows,
    }


def re_safe_ident(name: str) -> bool:
    import re

    return bool(re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", name or ""))


def execute_readonly_query(sql: str) -> dict[str, Any]:
    from sql_guard import validate_readonly_sql

    normalized, err = validate_readonly_sql(sql, default_limit=get_default_limit())
    if err:
        return {
            "ok": False,
            "error": err,
            "error_type": "guardrail",
            "sql": sql,
            "rows": [],
            "columns": [],
            "row_count": 0,
        }

    try:
        with get_connection() as conn:
            with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                cur.execute(normalized)
                if cur.description is None:
                    return {
                        "ok": False,
                        "error": "Query did not return a result set",
                        "error_type": "execution",
                        "sql": normalized,
                        "rows": [],
                        "columns": [],
                        "row_count": 0,
                    }
                columns = [d.name for d in cur.description]
                raw = cur.fetchall()
                rows = [{k: json_safe(v) for k, v in dict(r).items()} for r in raw]
        return {
            "ok": True,
            "error": None,
            "error_type": None,
            "sql": normalized,
            "rows": rows,
            "columns": columns,
            "row_count": len(rows),
        }
    except psycopg2.Error as exc:
        return {
            "ok": False,
            "error": str(exc).strip(),
            "error_type": "postgres",
            "sql": normalized,
            "rows": [],
            "columns": [],
            "row_count": 0,
            "pgcode": getattr(exc, "pgcode", None),
        }


def dumps(obj: Any) -> str:
    return json.dumps(obj, default=str, indent=2)
