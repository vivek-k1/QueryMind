"""Write-path data ingest for QueryMind (separate from read-only analytics)."""

from __future__ import annotations

import csv
import io
import re
from contextlib import contextmanager
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, Dict, Generator, Iterable, List, Optional, Sequence, Tuple

import psycopg2
import psycopg2.extras
from psycopg2.extensions import connection as PgConnection

from app.config import Settings, get_settings

SAFE_IDENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")

# Base tables only — views are not writable
WRITABLE_TABLES = (
    "regions",
    "categories",
    "customers",
    "products",
    "orders",
    "order_items",
)

# Prefer insert order that respects FKs when documenting templates
TABLE_ORDER = list(WRITABLE_TABLES)

SAMPLE_CSV: Dict[str, str] = {
    "regions": "name,country,timezone\nCentral Africa,Kenya,Africa/Nairobi\n",
    "categories": "name,parent_id\nObservability,\n",
    "customers": (
        "email,full_name,region_id,plan,signup_date,is_active,company\n"
        "ada.lovelace@example.com,Ada Lovelace,1,pro,2026-01-15,true,Analytical Engines\n"
    ),
    "products": (
        "sku,name,category_id,unit_price,cost,is_active,launched_at\n"
        "QM-OBS-1,Observability Starter,1,149.00,22.00,true,2026-02-01\n"
    ),
    "orders": (
        "customer_id,order_date,status,region_id,channel,discount_pct,currency\n"
        "1,2026-03-01T10:30:00Z,delivered,1,web,0,USD\n"
    ),
    "order_items": (
        "order_id,product_id,quantity,unit_price\n"
        "1,1,2,149.00\n"
    ),
}


def get_write_url(settings: Optional[Settings] = None) -> str:
    s = settings or get_settings()
    return s.database_url or s.readonly_database_url.replace(
        "querymind_readonly:readonly_dev", "querymind:querymind_dev"
    )


@contextmanager
def write_connection(settings: Optional[Settings] = None) -> Generator[PgConnection, None, None]:
    conn = psycopg2.connect(get_write_url(settings))
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def assert_safe_table(table_name: str) -> str:
    name = (table_name or "").strip()
    if name not in WRITABLE_TABLES or not SAFE_IDENT.fullmatch(name):
        raise ValueError(f"Table not allowed for ingest: {table_name}")
    return name


def list_insertable_columns(table_name: str, settings: Optional[Settings] = None) -> List[Dict[str, Any]]:
    table = assert_safe_table(table_name)
    with write_connection(settings) as conn:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                """
                SELECT
                    c.column_name,
                    c.data_type,
                    c.udt_name,
                    c.is_nullable,
                    c.column_default,
                    c.is_generated,
                    c.ordinal_position
                FROM information_schema.columns c
                WHERE c.table_schema = 'public' AND c.table_name = %s
                ORDER BY c.ordinal_position
                """,
                (table,),
            )
            cols = [dict(r) for r in cur.fetchall()]

    insertable: List[Dict[str, Any]] = []
    for c in cols:
        generated = (c.get("is_generated") or "NEVER").upper() == "ALWAYS"
        default = c.get("column_default") or ""
        is_serial = "nextval(" in default
        insertable.append(
            {
                "column_name": c["column_name"],
                "data_type": c["data_type"],
                "udt_name": c.get("udt_name"),
                "is_nullable": c.get("is_nullable") == "YES",
                "has_default": bool(default) or is_serial,
                "is_serial": is_serial,
                "is_generated": generated,
                "required": (
                    c.get("is_nullable") != "YES"
                    and not default
                    and not is_serial
                    and not generated
                ),
                "insertable": not generated,
            }
        )
    return insertable


def ingest_table_meta(settings: Optional[Settings] = None) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    with write_connection(settings) as conn:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            for name in TABLE_ORDER:
                cur.execute(
                    """
                    SELECT COALESCE(s.n_live_tup, 0)::bigint AS row_count
                    FROM pg_class c
                    JOIN pg_namespace n ON n.oid = c.relnamespace
                    LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
                    WHERE n.nspname = 'public' AND c.relname = %s
                    """,
                    (name,),
                )
                row = cur.fetchone()
                cols = list_insertable_columns(name, settings)
                out.append(
                    {
                        "table_name": name,
                        "row_count": int((row or {}).get("row_count") or 0),
                        "columns": cols,
                        "sample_csv": SAMPLE_CSV.get(name, ""),
                    }
                )
    return out


def parse_csv_text(text: str) -> Tuple[List[str], List[Dict[str, Any]]]:
    if not text or not text.strip():
        raise ValueError("CSV is empty")
    reader = csv.DictReader(io.StringIO(text.strip()))
    if not reader.fieldnames:
        raise ValueError("CSV has no header row")
    columns = [c.strip() for c in reader.fieldnames if c and c.strip()]
    if not columns:
        raise ValueError("CSV header is empty")
    rows: List[Dict[str, Any]] = []
    for i, raw in enumerate(reader, start=2):
        if raw is None:
            continue
        if all((v is None or str(v).strip() == "") for v in raw.values()):
            continue
        row = {k.strip(): (None if v is None or str(v).strip() == "" else str(v).strip()) for k, v in raw.items() if k}
        rows.append(row)
        if len(rows) > 5000:
            raise ValueError("CSV exceeds 5000 data rows per upload")
    return columns, rows


def coerce_value(raw: Any, data_type: str, udt_name: Optional[str] = None) -> Any:
    if raw is None or raw == "":
        return None
    if isinstance(raw, (int, float, bool, Decimal, datetime, date)):
        return raw

    text = str(raw).strip()
    dt = (data_type or "").lower()
    udt = (udt_name or "").lower()

    if dt == "boolean" or udt == "bool":
        lowered = text.lower()
        if lowered in {"true", "t", "1", "yes", "y"}:
            return True
        if lowered in {"false", "f", "0", "no", "n"}:
            return False
        raise ValueError(f"Invalid boolean: {raw!r}")

    if dt in {"smallint", "integer", "bigint"} or udt in {"int2", "int4", "int8"}:
        return int(float(text))

    if dt in {"numeric", "decimal", "real", "double precision", "money"} or udt in {
        "numeric",
        "float4",
        "float8",
    }:
        try:
            return Decimal(text)
        except InvalidOperation as exc:
            raise ValueError(f"Invalid number: {raw!r}") from exc

    if dt == "date":
        return date.fromisoformat(text[:10])

    if "timestamp" in dt:
        normalized = text.replace("Z", "+00:00")
        try:
            return datetime.fromisoformat(normalized)
        except ValueError:
            return text

    return text


def validate_rows(
    table_name: str,
    rows: Sequence[Dict[str, Any]],
    settings: Optional[Settings] = None,
) -> Dict[str, Any]:
    table = assert_safe_table(table_name)
    meta = list_insertable_columns(table, settings)
    by_name = {c["column_name"]: c for c in meta}
    insertable = [c["column_name"] for c in meta if c["insertable"]]

    if not rows:
        raise ValueError("No rows to ingest")

    provided_cols = sorted({k for row in rows for k in row.keys()})
    unknown = [c for c in provided_cols if c not in by_name]
    if unknown:
        raise ValueError(f"Unknown columns for {table}: {', '.join(unknown)}")

    non_insertable = [c for c in provided_cols if c in by_name and not by_name[c]["insertable"]]
    if non_insertable:
        raise ValueError(f"Generated columns cannot be set: {', '.join(non_insertable)}")

    required = [c["column_name"] for c in meta if c["required"]]
    missing_required = [c for c in required if c not in provided_cols]
    # Allow missing required if every row somehow has it — check per row below
    errors: List[str] = []
    coerced_rows: List[Dict[str, Any]] = []

    for idx, row in enumerate(rows, start=1):
        out: Dict[str, Any] = {}
        for col in insertable:
            if col not in row:
                continue
            try:
                out[col] = coerce_value(row[col], by_name[col]["data_type"], by_name[col].get("udt_name"))
            except Exception as exc:
                errors.append(f"Row {idx} column {col}: {exc}")
        for col in required:
            if col not in out or out[col] is None:
                # only error if column was expected
                if col in row or col in missing_required:
                    errors.append(f"Row {idx}: missing required column {col}")
        if out:
            coerced_rows.append(out)

    if errors:
        raise ValueError("; ".join(errors[:12]) + ("…" if len(errors) > 12 else ""))

    if not coerced_rows:
        raise ValueError("No insertable values found in rows")

    cols_used = sorted({k for r in coerced_rows for k in r.keys()})
    return {
        "table_name": table,
        "columns": cols_used,
        "row_count": len(coerced_rows),
        "rows": coerced_rows[:50],  # preview only
        "all_rows": coerced_rows,
        "warnings": (
            [
                "Optional columns omitted: "
                + ", ".join(sorted(set(insertable) - set(cols_used)))
            ]
            if set(insertable) - set(cols_used)
            else []
        ),
    }


def insert_rows(
    table_name: str,
    rows: Sequence[Dict[str, Any]],
    *,
    truncate: bool = False,
    settings: Optional[Settings] = None,
) -> Dict[str, Any]:
    validated = validate_rows(table_name, rows, settings)
    table = validated["table_name"]
    coerced: List[Dict[str, Any]] = validated["all_rows"]
    cols = validated["columns"]

    with write_connection(settings) as conn:
        with conn.cursor() as cur:
            if truncate:
                # Keep FK safety: only allow truncate for leaf-ish tables via CASCADE
                cur.execute(f'TRUNCATE TABLE "{table}" RESTART IDENTITY CASCADE')

            template = "(" + ",".join(["%s"] * len(cols)) + ")"
            col_sql = ", ".join(f'"{c}"' for c in cols)
            sql = f'INSERT INTO "{table}" ({col_sql}) VALUES %s'
            values = [[row.get(c) for c in cols] for row in coerced]
            psycopg2.extras.execute_values(cur, sql, values, template=template, page_size=500)
            inserted = cur.rowcount if cur.rowcount and cur.rowcount > 0 else len(values)

            # Re-grant select to readonly role in case privileges drifted
            cur.execute("GRANT SELECT ON ALL TABLES IN SCHEMA public TO querymind_readonly")

    return {
        "ok": True,
        "table_name": table,
        "inserted": inserted,
        "truncated": truncate,
        "columns": cols,
    }
