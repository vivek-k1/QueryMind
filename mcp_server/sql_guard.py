"""Application-level SQL guardrails for read-only query execution."""

from __future__ import annotations

import re
from typing import Tuple

import sqlparse
from sqlparse.sql import Statement, Token
from sqlparse.tokens import DML, Keyword

FORBIDDEN_KEYWORDS = {
    "INSERT",
    "UPDATE",
    "DELETE",
    "DROP",
    "ALTER",
    "TRUNCATE",
    "CREATE",
    "GRANT",
    "REVOKE",
    "COPY",
    "EXECUTE",
    "CALL",
    "MERGE",
    "REPLACE",
    "ATTACH",
    "DETACH",
    "VACUUM",
    "ANALYZE",
    "REINDEX",
    "CLUSTER",
    "COMMENT",
    "SECURITY",
    "OWNER",
    "SET",
    "RESET",
    "SHOW",
    "LISTEN",
    "NOTIFY",
    "LOAD",
    "DO",
    "LOCK",
    "UNLOCK",
    "PREPARE",
    "DEALLOCATE",
    "DISCARD",
    "REASSIGN",
    "REFRESH",
}

FORBIDDEN_PATTERN = re.compile(
    r"\b(" + "|".join(sorted(FORBIDDEN_KEYWORDS)) + r")\b",
    re.IGNORECASE,
)

MULTI_STATEMENT_SPLIT = re.compile(r";\s*\S", re.DOTALL)


def _strip_comments(sql: str) -> str:
    return sqlparse.format(sql, strip_comments=True).strip()


def _statement_is_select(stmt: Statement) -> bool:
    for token in stmt.tokens:
        if token.is_whitespace:
            continue
        if isinstance(token, Token) and token.ttype in (DML, Keyword):
            return token.value.upper() in {"SELECT", "WITH"}
        if token.ttype in (DML, Keyword):
            return str(token.value).upper() in {"SELECT", "WITH"}
        # First meaningful token for CTE / SELECT
        text = str(token.value).strip().upper()
        if text.startswith("WITH") or text.startswith("SELECT"):
            return True
        return False
    return False


def validate_readonly_sql(sql: str, default_limit: int = 500) -> Tuple[str, None] | Tuple[None, str]:
    """
    Validate SQL is a single read-only SELECT (or WITH ... SELECT).
    Returns (normalized_sql, None) on success or (None, error_message) on failure.
    Also injects LIMIT if missing.
    """
    if not sql or not sql.strip():
        return None, "Empty SQL statement"

    cleaned = _strip_comments(sql)
    if not cleaned:
        return None, "Empty SQL after stripping comments"

    # Reject multiple statements (anything after a terminating semicolon with more SQL)
    without_trailing = cleaned.rstrip().rstrip(";")
    if MULTI_STATEMENT_SPLIT.search(without_trailing + ";x" if without_trailing.endswith(";") else cleaned):
        # Simpler check: more than one non-empty statement
        statements = [s for s in sqlparse.parse(cleaned) if str(s).strip()]
        if len(statements) > 1:
            return None, "Multi-statement SQL is not allowed"

    if FORBIDDEN_PATTERN.search(cleaned):
        match = FORBIDDEN_PATTERN.search(cleaned)
        kw = match.group(1).upper() if match else "FORBIDDEN"
        return None, f"Forbidden keyword detected: {kw}. Only SELECT queries are allowed."

    parsed = sqlparse.parse(cleaned)
    if not parsed:
        return None, "Unable to parse SQL"

    statements = [s for s in parsed if str(s).strip()]
    if len(statements) != 1:
        return None, "Exactly one SQL statement is required"

    stmt = statements[0]
    first = str(stmt).lstrip().upper()
    if not (first.startswith("SELECT") or first.startswith("WITH")):
        return None, "Only SELECT / WITH ... SELECT statements are allowed"

    if not (first.startswith("SELECT") or first.startswith("WITH")):
        return None, "Only SELECT / WITH ... SELECT statements are allowed"

    # Reject SELECT INTO / FOR UPDATE style mutations
    upper = cleaned.upper()
    if re.search(r"\bINTO\s+\w+", upper) and not re.search(r"\bINSERT\b", upper):
        # Allow SELECT ... INTO is write; block it
        if re.search(r"\bSELECT\b.+\bINTO\b", upper, re.DOTALL):
            return None, "SELECT INTO is not allowed"
    if re.search(r"\bFOR\s+UPDATE\b", upper):
        return None, "FOR UPDATE is not allowed"

    normalized = without_trailing if without_trailing else cleaned.rstrip().rstrip(";")

    # Inject LIMIT if absent (skip if already has LIMIT / FETCH)
    if not re.search(r"\bLIMIT\b", normalized, re.IGNORECASE) and not re.search(
        r"\bFETCH\s+FIRST\b", normalized, re.IGNORECASE
    ):
        normalized = f"{normalized}\nLIMIT {int(default_limit)}"

    return normalized, None
