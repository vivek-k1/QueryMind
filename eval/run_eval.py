#!/usr/bin/env python3
"""
QueryMind evaluation harness.

Runs the 50-question benchmark twice:
  1) Baseline — max_retries = 0 (Pass@1)
  2) With self-correction — max_retries = 3

Accuracy is measured by comparing agent result sets to golden SQL result sets
(not string-matching SQL).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import time
from collections import Counter
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Set, Tuple

ROOT = Path(__file__).resolve().parents[1]
EVAL_DIR = Path(__file__).resolve().parent
BACKEND_DIR = ROOT / "backend"
MCP_DIR = ROOT / "mcp_server"

for p in (str(BACKEND_DIR), str(MCP_DIR), str(ROOT)):
    if p not in sys.path:
        sys.path.insert(0, p)

from dotenv import load_dotenv

load_dotenv(BACKEND_DIR / ".env")
load_dotenv(ROOT / ".env")
load_dotenv(EVAL_DIR / ".env")


def _json_safe(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, bytes):
        return value.hex()
    return value


def normalize_cell(value: Any) -> str:
    v = _json_safe(value)
    if v is None:
        return "∅"
    if isinstance(v, float):
        return f"{v:.6f}".rstrip("0").rstrip(".") if "." in f"{v:.6f}" else f"{v:.6f}"
    if isinstance(v, bool):
        return "true" if v else "false"
    return str(v).strip()


def rows_to_multiset(
    rows: Sequence[Dict[str, Any]],
    columns: Optional[Sequence[str]] = None,
) -> Counter:
    if not rows:
        return Counter()
    cols = list(columns) if columns else list(rows[0].keys())
    bag: Counter = Counter()
    for row in rows:
        key = tuple(normalize_cell(row.get(c)) for c in cols)
        bag[key] += 1
    return bag


def column_compatible(agent_cols: Sequence[str], golden_cols: Sequence[str]) -> bool:
    if not golden_cols:
        return True
    # Allow extra columns; require golden columns present (case-insensitive match by position fallback)
    agent_l = [c.lower() for c in agent_cols]
    gold_l = [c.lower() for c in golden_cols]
    if agent_l == gold_l:
        return True
    # Same arity — compare as positional bags
    if len(agent_cols) == len(golden_cols):
        return True
    return all(g in agent_l for g in gold_l)


def align_rows(
    agent_rows: List[Dict[str, Any]],
    agent_cols: List[str],
    golden_rows: List[Dict[str, Any]],
    golden_cols: List[str],
) -> Tuple[Counter, Counter]:
    """Build comparable multisets, preferring name overlap then positional."""
    if not golden_rows and not agent_rows:
        return Counter(), Counter()

    agent_lmap = {c.lower(): c for c in agent_cols}
    gold_l = [c.lower() for c in golden_cols]
    if all(g in agent_lmap for g in gold_l) and gold_l:
        mapped = [agent_lmap[g] for g in gold_l]
        a = rows_to_multiset(agent_rows, mapped)
        g = rows_to_multiset(golden_rows, golden_cols)
        return a, g

    # Positional fallback when arities match
    if len(agent_cols) == len(golden_cols) and agent_cols and golden_cols:
        a_rows = [
            {golden_cols[i]: row.get(agent_cols[i]) for i in range(len(golden_cols))}
            for row in agent_rows
        ]
        return rows_to_multiset(a_rows, golden_cols), rows_to_multiset(golden_rows, golden_cols)

    return rows_to_multiset(agent_rows, agent_cols), rows_to_multiset(golden_rows, golden_cols)


def results_match(
    agent_rows: List[Dict[str, Any]],
    agent_cols: List[str],
    golden_rows: List[Dict[str, Any]],
    golden_cols: List[str],
    ordered: bool = False,
    top_n: Optional[int] = None,
) -> bool:
    if ordered and top_n:
        agent_rows = agent_rows[:top_n]
        golden_rows = golden_rows[:top_n]
        # Ordered: compare sequence of tuples
        a_bag, g_bag = align_rows(agent_rows, agent_cols, golden_rows, golden_cols)
        # For ordered top-N, require exact sequence equality on normalized tuples
        cols_g = golden_cols
        agent_lmap = {c.lower(): c for c in agent_cols}
        if all(g.lower() in agent_lmap for g in cols_g) and cols_g:
            mapped = [agent_lmap[g.lower()] for g in cols_g]
            a_seq = [tuple(normalize_cell(r.get(c)) for c in mapped) for r in agent_rows]
            g_seq = [tuple(normalize_cell(r.get(c)) for c in cols_g) for r in golden_rows]
            return a_seq == g_seq
        if len(agent_cols) == len(cols_g):
            a_seq = [tuple(normalize_cell(r.get(agent_cols[i])) for i in range(len(cols_g))) for r in agent_rows]
            g_seq = [tuple(normalize_cell(r.get(cols_g[i])) for i in range(len(cols_g))) for r in golden_rows]
            return a_seq == g_seq

    a_bag, g_bag = align_rows(agent_rows, agent_cols, golden_rows, golden_cols)
    return a_bag == g_bag


def classify_error(error: Optional[str]) -> str:
    if not error:
        return "unknown"
    e = error.lower()
    if "syntax" in e or "parse" in e:
        return "syntax"
    if "column" in e or "does not exist" in e or "undefined" in e:
        return "schema"
    if "group by" in e or "aggregate" in e or "type" in e or "cast" in e:
        return "type_grouping"
    if "timeout" in e or "canceling statement" in e:
        return "timeout"
    if "forbidden" in e or "multi-statement" in e or "only select" in e:
        return "guardrail"
    if "0 rows" in e or "empty" in e:
        return "empty_result"
    return "other"


def execute_sql(sql: str) -> Dict[str, Any]:
    import db as mcp_db  # type: ignore

    return mcp_db.execute_readonly_query(sql)


async def run_agent(question: str, max_retries: int):
    from app.agent.orchestrator import AgentOrchestrator
    from app.config import get_settings

    settings = get_settings()
    agent = AgentOrchestrator(settings=settings)
    return await agent.run(question, max_retries=max_retries)


def load_questions(path: Path, limit: Optional[int] = None) -> List[Dict[str, Any]]:
    data = json.loads(path.read_text(encoding="utf-8"))
    questions = data["questions"] if isinstance(data, dict) else data
    if limit:
        questions = questions[:limit]
    return questions


def validate_golden(questions: List[Dict[str, Any]]) -> List[str]:
    errors: List[str] = []
    for q in questions:
        result = execute_sql(q["golden_sql"])
        if not result.get("ok"):
            errors.append(f"{q['id']}: golden SQL failed: {result.get('error')}")
            continue
        sig = q.get("expected_signature") or {}
        min_rows = int(sig.get("min_rows") or 0)
        if result.get("row_count", 0) < min_rows:
            errors.append(
                f"{q['id']}: golden returned {result.get('row_count')} rows, expected >= {min_rows}"
            )
    return errors


async def evaluate_question(
    q: Dict[str, Any],
    golden_rows: List[Dict[str, Any]],
    golden_cols: List[str],
) -> Dict[str, Any]:
    ordered = bool((q.get("expected_signature") or {}).get("ordered"))
    # Treat LIMIT N ranked queries as ordered top-N when LIMIT present
    top_n = None
    gl = q["golden_sql"].upper()
    if "LIMIT" in gl and ordered:
        import re

        m = re.search(r"LIMIT\s+(\d+)", gl)
        if m:
            top_n = int(m.group(1))

    t0 = time.perf_counter()
    baseline = await run_agent(q["question"], max_retries=0)
    baseline_ms = (time.perf_counter() - t0) * 1000

    baseline_pass = False
    if baseline.success:
        baseline_pass = results_match(
            baseline.rows,
            baseline.columns,
            golden_rows,
            golden_cols,
            ordered=ordered,
            top_n=top_n,
        )

    t1 = time.perf_counter()
    corrected = await run_agent(q["question"], max_retries=3)
    corrected_ms = (time.perf_counter() - t1) * 1000

    corrected_pass = False
    if corrected.success:
        corrected_pass = results_match(
            corrected.rows,
            corrected.columns,
            golden_rows,
            golden_cols,
            ordered=ordered,
            top_n=top_n,
        )

    retries_used = max(0, len(corrected.attempts) - 1) if corrected.attempts else 0
    error_type = None
    if not baseline_pass and corrected_pass:
        # Prefer first failed attempt error type
        for a in corrected.attempts:
            if a.status in ("error", "empty") and a.error:
                error_type = classify_error(a.error)
                break
        if error_type is None:
            error_type = "empty_result" if baseline.success else classify_error(baseline.error)

    return {
        "id": q["id"],
        "question": q["question"],
        "category": q.get("category"),
        "baseline_pass": baseline_pass,
        "corrected_pass": corrected_pass,
        "retries_used": retries_used,
        "error_type": error_type,
        "latency_ms_baseline": round(baseline_ms, 2),
        "latency_ms_corrected": round(corrected_ms, 2),
        "baseline_sql": baseline.sql,
        "corrected_sql": corrected.sql,
        "baseline_error": baseline.error
        if not baseline.success
        else (None if baseline_pass else "Result set mismatch vs golden"),
        "corrected_error": corrected.error
        if not corrected.success
        else (None if corrected_pass else "Result set mismatch vs golden"),
        "golden_row_count": len(golden_rows),
        "baseline_row_count": len(baseline.rows),
        "corrected_row_count": len(corrected.rows),
    }


def summarize(results: List[Dict[str, Any]]) -> Dict[str, Any]:
    n = len(results) or 1
    baseline_ok = sum(1 for r in results if r["baseline_pass"])
    corrected_ok = sum(1 for r in results if r["corrected_pass"])
    baseline_acc = baseline_ok / n
    corrected_acc = corrected_ok / n
    breakdown: Counter = Counter()
    for r in results:
        if (not r["baseline_pass"]) and r["corrected_pass"] and r.get("error_type"):
            breakdown[r["error_type"]] += 1

    return {
        "baseline_accuracy": round(baseline_acc, 4),
        "corrected_accuracy": round(corrected_acc, 4),
        "lift_pp": round(corrected_acc - baseline_acc, 4),
        "baseline_pass_count": baseline_ok,
        "corrected_pass_count": corrected_ok,
        "avg_retries": round(sum(r["retries_used"] for r in results) / n, 3),
        "avg_latency_ms_baseline": round(
            sum(r["latency_ms_baseline"] for r in results) / n, 2
        ),
        "avg_latency_ms_corrected": round(
            sum(r["latency_ms_corrected"] for r in results) / n, 2
        ),
        "error_breakdown": dict(breakdown),
        "total_questions": len(results),
    }


def render_markdown(summary: Dict[str, Any], results: List[Dict[str, Any]]) -> str:
    lines = [
        "# QueryMind Evaluation Report",
        "",
        f"- Questions: **{summary['total_questions']}**",
        f"- Baseline accuracy (Pass@1): **{summary['baseline_accuracy'] * 100:.1f}%** "
        f"({summary['baseline_pass_count']}/{summary['total_questions']})",
        f"- Self-correction accuracy: **{summary['corrected_accuracy'] * 100:.1f}%** "
        f"({summary['corrected_pass_count']}/{summary['total_questions']})",
        f"- Absolute lift: **{summary['lift_pp'] * 100:+.1f} pp**",
        f"- Average retries: **{summary['avg_retries']:.2f}**",
        f"- Avg latency baseline / corrected: "
        f"**{summary['avg_latency_ms_baseline']:.0f} ms** / "
        f"**{summary['avg_latency_ms_corrected']:.0f} ms**",
        "",
        "## Errors fixed by self-correction",
        "",
    ]
    if summary["error_breakdown"]:
        for k, v in sorted(summary["error_breakdown"].items(), key=lambda x: -x[1]):
            lines.append(f"- `{k}`: {v}")
    else:
        lines.append("- None recorded")

    lines.extend(["", "## Per-question", "", "| ID | Baseline | Corrected | Retries | Category |", "|---|---|---|---|---|"])
    for r in results:
        lines.append(
            f"| {r['id']} | {'✅' if r['baseline_pass'] else '❌'} | "
            f"{'✅' if r['corrected_pass'] else '❌'} | {r['retries_used']} | {r.get('category') or ''} |"
        )
    lines.append("")
    return "\n".join(lines)


def render_terminal(summary: Dict[str, Any]) -> str:
    return (
        "\n=== QueryMind Eval ===\n"
        f"Baseline Pass@1:     {summary['baseline_accuracy'] * 100:5.1f}%  "
        f"({summary['baseline_pass_count']}/{summary['total_questions']})\n"
        f"With self-correction:{summary['corrected_accuracy'] * 100:5.1f}%  "
        f"({summary['corrected_pass_count']}/{summary['total_questions']})\n"
        f"Lift:                {summary['lift_pp'] * 100:+5.1f} pp\n"
        f"Avg retries:         {summary['avg_retries']:.2f}\n"
        f"Avg latency (base):  {summary['avg_latency_ms_baseline']:.0f} ms\n"
        f"Avg latency (corr):  {summary['avg_latency_ms_corrected']:.0f} ms\n"
        f"Error breakdown:     {summary['error_breakdown']}\n"
    )


async def main_async(args: argparse.Namespace) -> int:
    questions_path = Path(args.questions)
    questions = load_questions(questions_path, limit=args.limit)
    print(f"Loaded {len(questions)} questions from {questions_path}")

    if args.validate_only:
        errs = validate_golden(questions)
        if errs:
            print("Golden SQL validation FAILED:")
            for e in errs:
                print(f"  - {e}")
            return 1
        print("All golden SQL queries executed successfully.")
        return 0

    # Precompute golden results
    golden_cache: Dict[str, Tuple[List[Dict[str, Any]], List[str]]] = {}
    for q in questions:
        res = execute_sql(q["golden_sql"])
        if not res.get("ok"):
            print(f"FATAL: golden SQL failed for {q['id']}: {res.get('error')}")
            return 1
        golden_cache[q["id"]] = (list(res.get("rows") or []), list(res.get("columns") or []))

    results: List[Dict[str, Any]] = []
    for i, q in enumerate(questions, 1):
        print(f"[{i}/{len(questions)}] {q['id']}: {q['question'][:72]}...")
        grow, gcols = golden_cache[q["id"]]
        try:
            row = await evaluate_question(q, grow, gcols)
        except Exception as exc:
            row = {
                "id": q["id"],
                "question": q["question"],
                "category": q.get("category"),
                "baseline_pass": False,
                "corrected_pass": False,
                "retries_used": 0,
                "error_type": "other",
                "latency_ms_baseline": 0,
                "latency_ms_corrected": 0,
                "baseline_sql": "",
                "corrected_sql": "",
                "baseline_error": str(exc),
                "corrected_error": str(exc),
                "golden_row_count": len(grow),
                "baseline_row_count": 0,
                "corrected_row_count": 0,
            }
            print(f"  ERROR: {exc}")
        else:
            print(
                f"  baseline={'PASS' if row['baseline_pass'] else 'FAIL'} "
                f"corrected={'PASS' if row['corrected_pass'] else 'FAIL'} "
                f"retries={row['retries_used']}"
            )
        results.append(row)

    summary = summarize(results)
    payload = {
        "available": True,
        "generated_at": datetime.utcnow().isoformat() + "Z",
        "summary": summary,
        "questions": results,
    }

    out_json = Path(args.output)
    out_md = Path(args.markdown)
    out_json.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    out_md.write_text(render_markdown(summary, results), encoding="utf-8")

    print(render_terminal(summary))
    print(f"Wrote {out_json}")
    print(f"Wrote {out_md}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="QueryMind 50-question evaluation harness")
    p.add_argument(
        "--questions",
        default=str(EVAL_DIR / "questions.json"),
        help="Path to questions.json",
    )
    p.add_argument(
        "--output",
        default=str(EVAL_DIR / "eval_results.json"),
        help="Output JSON path",
    )
    p.add_argument(
        "--markdown",
        default=str(EVAL_DIR / "eval_report.md"),
        help="Output Markdown report path",
    )
    p.add_argument("--limit", type=int, default=None, help="Run only first N questions")
    p.add_argument(
        "--validate-only",
        action="store_true",
        help="Only validate golden SQL against the database",
    )
    return p


def main() -> None:
    args = build_parser().parse_args()
    raise SystemExit(asyncio.run(main_async(args)))


if __name__ == "__main__":
    main()
