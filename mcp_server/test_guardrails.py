#!/usr/bin/env python3
"""Quick unit checks for SQL guardrails (no DB required)."""

from sql_guard import validate_readonly_sql


def assert_ok(sql: str) -> None:
    out, err = validate_readonly_sql(sql)
    assert err is None, f"Expected OK for {sql!r}, got {err}"
    assert out is not None
    assert "LIMIT" in out.upper()


def assert_err(sql: str, contains: str | None = None) -> None:
    out, err = validate_readonly_sql(sql)
    assert out is None and err, f"Expected error for {sql!r}"
    if contains:
        assert contains.lower() in err.lower(), f"{contains!r} not in {err!r}"


def main() -> None:
    assert_ok("SELECT 1")
    assert_ok("WITH x AS (SELECT 1 AS n) SELECT * FROM x")
    assert_ok("SELECT * FROM products LIMIT 10")

    assert_err("DELETE FROM products", "Forbidden")
    assert_err("UPDATE products SET name = 'x'", "Forbidden")
    assert_err("DROP TABLE products", "Forbidden")
    assert_err("SELECT 1; SELECT 2", "Multi-statement")
    assert_err("INSERT INTO products VALUES (1)", "Forbidden")
    assert_err("", "Empty")

    print("All guardrail tests passed.")


if __name__ == "__main__":
    main()
