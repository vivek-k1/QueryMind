"""OpenAI-compatible LLM client with structured JSON helpers."""

from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional

from openai import AsyncOpenAI

from app.config import Settings


def extract_json(text: str) -> Dict[str, Any]:
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        match = re.search(r"\{[\s\S]*\}", text)
        if match:
            return json.loads(match.group(0))
        raise


class LLMClient:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.enabled = bool(settings.openai_api_key)
        self._client: Optional[AsyncOpenAI] = None
        if self.enabled:
            self._client = AsyncOpenAI(
                api_key=settings.openai_api_key,
                base_url=settings.openai_base_url,
            )

    async def chat_json(
        self,
        system: str,
        user: str,
        temperature: float = 0.1,
    ) -> Dict[str, Any]:
        if not self.enabled or self._client is None:
            raise RuntimeError(
                "OPENAI_API_KEY is not configured. Set it in backend/.env to enable the agent."
            )
        resp = await self._client.chat.completions.create(
            model=self.settings.openai_model,
            temperature=temperature,
            response_format={"type": "json_object"},
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
        )
        content = resp.choices[0].message.content or "{}"
        return extract_json(content)

    async def chat_text(self, system: str, user: str, temperature: float = 0.2) -> str:
        if not self.enabled or self._client is None:
            raise RuntimeError("OPENAI_API_KEY is not configured.")
        resp = await self._client.chat.completions.create(
            model=self.settings.openai_model,
            temperature=temperature,
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
        )
        return (resp.choices[0].message.content or "").strip()


SCHEMA_SQL_SYSTEM = """You are QueryMind, an expert PostgreSQL analytics engineer.
Given a database schema and a natural-language question, produce a single read-only SQL query.

Rules:
- ONLY SELECT or WITH ... SELECT. Never mutate data.
- Prefer explicit column names over SELECT *.
- Use proper JOINs on foreign keys. Qualify columns when ambiguous.
- For revenue, use order_items.quantity * order_items.unit_price (or line_total), and respect order status (typically exclude cancelled/refunded unless asked).
- For time windows, use order_date with date_trunc / INTERVAL.
- Add ORDER BY for ranked results. Keep result sets analytical (aggregations preferred).
- Do NOT include a trailing semicolon.
- Recommend a chart type: bar | line | area | pie | table with xKey and yKeys.

Return strict JSON:
{
  "sql": "...",
  "chartType": "bar|line|area|pie|table",
  "xKey": "column_name_or_null",
  "yKeys": ["col1"],
  "title": "short chart title",
  "unit": "optional unit or null",
  "rationale": "one sentence"
}
"""

CORRECT_SQL_SYSTEM = """You are QueryMind's SQL self-correction engine.
A previous PostgreSQL query failed or returned an empty/invalid result.
Diagnose using the exact error message and schema, then rewrite a corrected SELECT query.

Rules:
- Fix column names, joins, types, GROUP BY, date functions, and aliases.
- Keep the query read-only SELECT / WITH.
- Do NOT include a trailing semicolon.
- Preserve the analytical intent of the original question.

Return strict JSON:
{
  "sql": "...",
  "chartType": "bar|line|area|pie|table",
  "xKey": "column_name_or_null",
  "yKeys": ["col1"],
  "title": "short chart title",
  "unit": "optional unit or null",
  "diagnosis": "what went wrong",
  "fix_summary": "short UI-friendly fix description"
}
"""

SYNTH_SYSTEM = """You are QueryMind, a sharp data analyst.
Given the user's question and the query result rows, write a concise executive insight (2-4 sentences).
Bold key metrics by wrapping them in **double asterisks**.
Highlight trends, comparisons, and notable outliers. Do not invent numbers not present in the data.
Also refine the chart config if needed.

Return strict JSON:
{
  "explanation": "plain English insight with **bold** metrics",
  "chartType": "bar|line|area|pie|table",
  "xKey": "column or null",
  "yKeys": ["numeric cols"],
  "title": "chart title",
  "unit": "optional or null"
}
"""


def schema_prompt_block(schemas: List[Dict[str, Any]]) -> str:
    parts: List[str] = []
    for s in schemas:
        cols = ", ".join(
            f"{c.get('column_name')} {c.get('data_type')}" for c in s.get("columns", [])
        )
        fks = "; ".join(
            f"{fk.get('column_name')}->{fk.get('foreign_table')}.{fk.get('foreign_column')}"
            for fk in s.get("foreign_keys", [])
        )
        samples = json.dumps(s.get("sample_rows", [])[:2], default=str)
        parts.append(
            f"TABLE {s.get('table_name')}:\n  columns: {cols}\n  fks: {fks or 'none'}\n  samples: {samples}"
        )
    return "\n\n".join(parts)
