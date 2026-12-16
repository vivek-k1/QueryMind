"""Self-correcting NL→SQL agent with SSE event stream."""

from __future__ import annotations

import asyncio
import json
import time
import uuid
from datetime import datetime, timezone
from typing import Any, AsyncIterator, Callable, Dict, List, Optional

from app.agent.llm import (
    CORRECT_SQL_SYSTEM,
    SCHEMA_SQL_SYSTEM,
    SYNTH_SYSTEM,
    LLMClient,
    schema_prompt_block,
)
from app.config import Settings, get_settings
from app.mcp_client import MCPTools, get_mcp_tools
from app.models import (
    AgentStep,
    AttemptLog,
    ChartConfig,
    ChartType,
    QueryResult,
)

# In-memory query history for the UI
_HISTORY: List[Dict[str, Any]] = []
_HISTORY_LOCK = asyncio.Lock()

SAMPLE_PROMPTS = [
    {
        "title": "Lost sales last month",
        "question": "Which products lost sales last month compared to the prior month?",
        "category": "Time series",
    },
    {
        "title": "Region revenue QoQ",
        "question": "Top 5 regions by revenue growth QoQ",
        "category": "Growth",
    },
    {
        "title": "Plan mix",
        "question": "What is the customer plan mix by region?",
        "category": "Segmentation",
    },
    {
        "title": "Channel AOV",
        "question": "Average order value by sales channel over the last 90 days",
        "category": "Channels",
    },
    {
        "title": "Category leaders",
        "question": "Which product categories generated the most net revenue this year?",
        "category": "Revenue",
    },
    {
        "title": "Churn risk orders",
        "question": "Show monthly cancelled and refunded order counts for the past 12 months",
        "category": "Ops",
    },
    {
        "title": "Enterprise spend",
        "question": "Top 10 enterprise customers by total spend in the last 6 months",
        "category": "Accounts",
    },
    {
        "title": "SKU margin",
        "question": "Which products have the highest estimated gross margin dollars this quarter?",
        "category": "Margin",
    },
]


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _chart_from_payload(data: Dict[str, Any], columns: Optional[List[str]] = None) -> ChartConfig:
    chart_type_raw = (data.get("chartType") or data.get("chart_type") or "table").lower()
    try:
        chart_type = ChartType(chart_type_raw)
    except ValueError:
        chart_type = ChartType.table
    y_keys = data.get("yKeys") or data.get("y_keys") or []
    if isinstance(y_keys, str):
        y_keys = [y_keys]
    x_key = data.get("xKey") if "xKey" in data else data.get("x_key")
    if columns and rows_hint_needed(x_key, y_keys, columns):
        x_key, y_keys = infer_axes(columns)
    return ChartConfig(
        chart_type=chart_type,
        x_key=x_key,
        y_keys=list(y_keys),
        title=data.get("title") or "Query results",
        unit=data.get("unit"),
    )


def rows_hint_needed(x_key: Any, y_keys: List[Any], columns: List[str]) -> bool:
    if not columns:
        return False
    if x_key and x_key not in columns:
        return True
    if y_keys and any(y not in columns for y in y_keys):
        return True
    return not x_key and not y_keys and len(columns) >= 2


def infer_axes(columns: List[str]) -> tuple[Optional[str], List[str]]:
    if not columns:
        return None, []
    if len(columns) == 1:
        return columns[0], []
    return columns[0], columns[1:3]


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
    return "other"


class AgentOrchestrator:
    def __init__(
        self,
        settings: Optional[Settings] = None,
        tools: Optional[MCPTools] = None,
        llm: Optional[LLMClient] = None,
    ) -> None:
        self.settings = settings or get_settings()
        self.tools = tools or get_mcp_tools(self.settings)
        self.llm = llm or LLMClient(self.settings)

    async def discover_schema(
        self,
        question: str,
        on_step: Optional[Callable[[AgentStep], Any]] = None,
    ) -> List[Dict[str, Any]]:
        await self._emit(
            on_step,
            AgentStep(step="schema", status="running", message="Reading schema"),
        )
        listed = await self.tools.list_tables()
        tables = listed.get("tables") or []
        # Prefer core ecommerce tables; fall back to all public tables
        preferred = {
            "products",
            "categories",
            "orders",
            "order_items",
            "customers",
            "regions",
            "v_order_revenue",
        }
        names = [t["table_name"] for t in tables if t["table_name"] in preferred]
        if not names:
            names = [t["table_name"] for t in tables][:12]

        schemas: List[Dict[str, Any]] = []
        for name in names:
            result = await self.tools.get_table_schema(name)
            if result.get("ok"):
                schemas.append(result)
        await self._emit(
            on_step,
            AgentStep(
                step="schema",
                status="done",
                message=f"Inspected {len(schemas)} tables",
                detail={"tables": [s.get("table_name") for s in schemas]},
            ),
        )
        return schemas

    async def generate_sql(
        self,
        question: str,
        schemas: List[Dict[str, Any]],
        on_step: Optional[Callable[[AgentStep], Any]] = None,
    ) -> Dict[str, Any]:
        await self._emit(
            on_step,
            AgentStep(step="draft", status="running", message="Drafting SQL"),
        )
        user = (
            f"Question: {question}\n\nSchema:\n{schema_prompt_block(schemas)}\n\n"
            "Return JSON with sql and chart config."
        )
        data = await self.llm.chat_json(SCHEMA_SQL_SYSTEM, user)
        await self._emit(
            on_step,
            AgentStep(
                step="draft",
                status="done",
                message="SQL draft ready",
                detail={"sql": data.get("sql"), "rationale": data.get("rationale")},
            ),
        )
        return data

    async def correct_sql(
        self,
        question: str,
        schemas: List[Dict[str, Any]],
        failed_sql: str,
        error: str,
        attempt: int,
        on_step: Optional[Callable[[AgentStep], Any]] = None,
    ) -> Dict[str, Any]:
        err_type = classify_error(error)
        ui_msg = {
            "syntax": "Error detected: fixing SQL syntax",
            "schema": "Error detected: fixing column name",
            "type_grouping": "Error detected: fixing types/grouping",
            "timeout": "Error detected: simplifying slow query",
            "guardrail": "Error detected: rewriting unsafe SQL",
            "other": "Error detected: self-correcting query",
        }.get(err_type, "Error detected: self-correcting query")

        await self._emit(
            on_step,
            AgentStep(
                step="retry",
                status="retry",
                message=ui_msg,
                detail={"attempt": attempt, "error": error, "error_type": err_type},
            ),
        )
        user = (
            f"Question: {question}\n\nSchema:\n{schema_prompt_block(schemas)}\n\n"
            f"Failed SQL:\n{failed_sql}\n\nPostgreSQL / guardrail error:\n{error}\n\n"
            "Return corrected JSON."
        )
        return await self.llm.chat_json(CORRECT_SQL_SYSTEM, user)

    async def execute_with_retries(
        self,
        question: str,
        schemas: List[Dict[str, Any]],
        initial: Dict[str, Any],
        max_retries: int,
        on_step: Optional[Callable[[AgentStep], Any]] = None,
    ) -> tuple[Dict[str, Any], List[AttemptLog], Dict[str, Any]]:
        attempts: List[AttemptLog] = []
        current = initial
        sql = (current.get("sql") or "").strip().rstrip(";")

        for attempt_number in range(0, max_retries + 1):
            await self._emit(
                on_step,
                AgentStep(
                    step="execute",
                    status="running",
                    message=f"Executing query (attempt {attempt_number + 1})",
                    detail={"sql": sql},
                ),
            )
            t0 = time.perf_counter()
            result = await self.tools.execute_readonly_query(sql)
            latency = (time.perf_counter() - t0) * 1000

            if result.get("ok") and (result.get("row_count") or 0) > 0:
                attempts.append(
                    AttemptLog(
                        attempt_number=attempt_number + 1,
                        sql=result.get("sql") or sql,
                        error=None,
                        status="success",
                        latency_ms=round(latency, 2),
                        row_count=int(result.get("row_count") or 0),
                    )
                )
                await self._emit(
                    on_step,
                    AgentStep(
                        step="execute",
                        status="done",
                        message=f"Query succeeded ({latency:.0f}ms)",
                        detail={"row_count": result.get("row_count")},
                    ),
                )
                return result, attempts, current

            # Empty result can still be "valid" on final attempt
            error = result.get("error") or (
                "Query returned 0 rows — result may be incorrect for this question"
                if result.get("ok")
                else "Unknown execution error"
            )
            status = "empty" if result.get("ok") and not result.get("error") else "error"
            attempts.append(
                AttemptLog(
                    attempt_number=attempt_number + 1,
                    sql=result.get("sql") or sql,
                    error=error,
                    status=status,  # type: ignore[arg-type]
                    latency_ms=round(latency, 2),
                    row_count=int(result.get("row_count") or 0),
                )
            )

            if attempt_number >= max_retries:
                if result.get("ok"):
                    await self._emit(
                        on_step,
                        AgentStep(
                            step="execute",
                            status="done",
                            message=f"Query succeeded with 0 rows ({latency:.0f}ms)",
                            detail={"row_count": 0},
                        ),
                    )
                    return result, attempts, current
                await self._emit(
                    on_step,
                    AgentStep(
                        step="execute",
                        status="error",
                        message="Query failed after retries",
                        detail={"error": error},
                    ),
                )
                return result, attempts, current

            current = await self.correct_sql(
                question, schemas, sql, error, attempt_number + 1, on_step
            )
            sql = (current.get("sql") or "").strip().rstrip(";")

        # Unreachable, but keeps type checkers happy
        return {"ok": False, "error": "exhausted retries", "rows": [], "columns": []}, attempts, current

    async def synthesize(
        self,
        question: str,
        result: Dict[str, Any],
        chart_seed: Dict[str, Any],
        on_step: Optional[Callable[[AgentStep], Any]] = None,
    ) -> tuple[str, ChartConfig]:
        await self._emit(
            on_step,
            AgentStep(step="synthesize", status="running", message="Writing insight summary"),
        )
        rows = result.get("rows") or []
        columns = result.get("columns") or []
        sample = rows[:40]
        user = (
            f"Question: {question}\nColumns: {columns}\n"
            f"Row count: {len(rows)}\nSample rows JSON:\n{json.dumps(sample, default=str)}\n"
            f"Draft chart: {json.dumps(chart_seed, default=str)}"
        )
        try:
            data = await self.llm.chat_json(SYNTH_SYSTEM, user)
            explanation = data.get("explanation") or "Analysis complete."
            chart = _chart_from_payload(data, columns)
        except Exception:
            explanation = (
                f"Returned **{len(rows)}** rows across **{len(columns)}** columns."
            )
            chart = _chart_from_payload(chart_seed, columns)

        await self._emit(
            on_step,
            AgentStep(step="synthesize", status="done", message="Insight ready"),
        )
        return explanation, chart

    async def run(
        self,
        question: str,
        max_retries: Optional[int] = None,
        on_step: Optional[Callable[[AgentStep], Any]] = None,
    ) -> QueryResult:
        t0 = time.perf_counter()
        retries = self.settings.max_retries if max_retries is None else max_retries
        steps: List[AgentStep] = []

        async def collect(step: AgentStep) -> None:
            steps.append(step)
            if on_step:
                maybe = on_step(step)
                if asyncio.iscoroutine(maybe):
                    await maybe

        try:
            schemas = await self.discover_schema(question, collect)
            if not schemas:
                raise RuntimeError("No tables available — is the database seeded?")

            initial = await self.generate_sql(question, schemas, collect)
            initial_sql = (initial.get("sql") or "").strip().rstrip(";")
            result, attempts, final_payload = await self.execute_with_retries(
                question, schemas, initial, retries, collect
            )

            final_sql = (result.get("sql") or final_payload.get("sql") or initial_sql).strip()
            corrected = any(a.status != "success" for a in attempts[:-1]) if attempts else False

            if not result.get("ok"):
                qr = QueryResult(
                    question=question,
                    explanation="The agent could not produce a valid query after self-correction.",
                    sql=final_sql,
                    initial_sql=initial_sql if corrected else None,
                    corrected=corrected,
                    chart=ChartConfig(chart_type=ChartType.table, title="Failed query"),
                    columns=[],
                    rows=[],
                    attempts=attempts,
                    steps=steps,
                    latency_ms=round((time.perf_counter() - t0) * 1000, 2),
                    success=False,
                    error=result.get("error"),
                )
                await self._store_history(qr)
                return qr

            explanation, chart = await self.synthesize(
                question, result, final_payload, collect
            )
            qr = QueryResult(
                question=question,
                explanation=explanation,
                sql=final_sql,
                initial_sql=initial_sql if corrected or initial_sql != final_sql else None,
                corrected=corrected or (initial_sql != final_sql),
                chart=chart,
                columns=list(result.get("columns") or []),
                rows=list(result.get("rows") or []),
                attempts=attempts,
                steps=steps,
                latency_ms=round((time.perf_counter() - t0) * 1000, 2),
                success=True,
            )
            await self._store_history(qr)
            return qr
        except Exception as exc:
            await collect(
                AgentStep(step="error", status="error", message=str(exc))
            )
            qr = QueryResult(
                question=question,
                explanation="",
                sql="",
                chart=ChartConfig(chart_type=ChartType.table, title="Error"),
                attempts=[],
                steps=steps,
                latency_ms=round((time.perf_counter() - t0) * 1000, 2),
                success=False,
                error=str(exc),
            )
            await self._store_history(qr)
            return qr

    async def _store_history(self, qr: QueryResult) -> None:
        item = {
            "id": str(uuid.uuid4()),
            "question": qr.question,
            "success": qr.success,
            "chart_type": qr.chart.chart_type.value if qr.chart else None,
            "created_at": _now_iso(),
            "explanation": qr.explanation[:240] if qr.explanation else None,
        }
        async with _HISTORY_LOCK:
            _HISTORY.insert(0, item)
            del _HISTORY[100:]

    @staticmethod
    async def _emit(
        on_step: Optional[Callable[[AgentStep], Any]],
        step: AgentStep,
    ) -> None:
        if on_step:
            maybe = on_step(step)
            if asyncio.iscoroutine(maybe):
                await maybe


async def run_query_stream(
    question: str,
    max_retries: Optional[int] = None,
) -> AsyncIterator[str]:
    """Yield SSE-formatted events for live UI updates, then a final result."""
    queue: asyncio.Queue[Optional[Dict[str, Any]]] = asyncio.Queue()

    async def on_step(step: AgentStep) -> None:
        await queue.put({"event": "step", "data": step.model_dump()})

    agent = AgentOrchestrator()

    async def runner() -> None:
        try:
            result = await agent.run(question, max_retries=max_retries, on_step=on_step)
            await queue.put({"event": "result", "data": result.model_dump()})
        except Exception as exc:
            await queue.put({"event": "error", "data": {"message": str(exc)}})
        finally:
            await queue.put(None)

    task = asyncio.create_task(runner())
    try:
        while True:
            item = await queue.get()
            if item is None:
                break
            payload = json.dumps(item["data"], default=str)
            yield f"event: {item['event']}\ndata: {payload}\n\n"
    finally:
        await task


def get_history() -> List[Dict[str, Any]]:
    return list(_HISTORY)


def get_sample_prompts() -> List[Dict[str, str]]:
    return list(SAMPLE_PROMPTS)
