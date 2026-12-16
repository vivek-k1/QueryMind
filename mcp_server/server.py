#!/usr/bin/env python3
"""QueryMind MCP server — read-only PostgreSQL tools over stdio."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

from dotenv import load_dotenv

# Ensure local imports work when launched as a script
ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

load_dotenv(ROOT / ".env")
load_dotenv(ROOT.parent / ".env")

from mcp.server.fastmcp import FastMCP

import db

mcp = FastMCP(
    "querymind-postgres",
    instructions=(
        "Read-only PostgreSQL tools for QueryMind. "
        "Use list_tables, get_table_schema, and execute_readonly_query. "
        "Never attempt writes — only SELECT is permitted."
    ),
)


@mcp.tool()
def list_tables() -> str:
    """Return public table/view names with approximate row counts."""
    try:
        tables = db.list_tables()
        return db.dumps({"ok": True, "tables": tables})
    except Exception as exc:
        return db.dumps({"ok": False, "error": str(exc), "tables": []})


@mcp.tool()
def get_table_schema(table_name: str) -> str:
    """
    Return columns, data types, foreign keys, and up to 3 sample rows for a table.

    Args:
        table_name: Exact public table or view name.
    """
    try:
        schema = db.get_table_schema(table_name)
        return db.dumps({"ok": True, **schema})
    except Exception as exc:
        return db.dumps({"ok": False, "error": str(exc), "table_name": table_name})


@mcp.tool()
def execute_readonly_query(sql: str) -> str:
    """
    Validate and execute a single SELECT-only SQL query.
    Non-SELECT, multi-statement, and write DDL/DML are rejected.
    A LIMIT 500 is applied when missing. statement_timeout is enforced.

    Args:
        sql: A single PostgreSQL SELECT (or WITH ... SELECT) statement.
    """
    result = db.execute_readonly_query(sql)
    return db.dumps(result)


def main() -> None:
    # Fail fast if DB unreachable (helpful for local setup)
    url = db.get_database_url()
    host = url.split("@")[-1] if "@" in url else url
    print(f"[querymind-mcp] starting (db={host})", file=sys.stderr)
    mcp.run(transport=os.getenv("MCP_TRANSPORT", "stdio"))


if __name__ == "__main__":
    main()
