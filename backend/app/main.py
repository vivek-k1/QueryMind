"""QueryMind FastAPI application."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.agent.orchestrator import (
    AgentOrchestrator,
    get_history,
    get_sample_prompts,
    run_query_stream,
)
from app.config import get_settings
from app.mcp_client import get_mcp_tools
from app.models import QueryRequest, QueryResult, SchemaResponse, SchemaTableSummary

settings = get_settings()

app = FastAPI(
    title="QueryMind API",
    description="Natural language → SQL analytics agent with self-correction",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class EvalRunRequest(BaseModel):
    max_retries: int = Field(default=3, ge=0, le=5)
    limit: Optional[int] = Field(default=None, ge=1, le=50)


@app.get("/health")
async def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "mcp_mode": settings.mcp_mode,
        "model": settings.openai_model,
        "llm_configured": bool(settings.openai_api_key),
    }


@app.get("/api/schema", response_model=SchemaResponse)
async def api_schema() -> SchemaResponse:
    tools = get_mcp_tools(settings)
    listed = await tools.list_tables()
    if not listed.get("ok"):
        raise HTTPException(status_code=503, detail=listed.get("error") or "Schema unavailable")
    tables: List[SchemaTableSummary] = []
    for t in listed.get("tables") or []:
        name = t["table_name"]
        detail = await tools.get_table_schema(name)
        columns = detail.get("columns") or [] if detail.get("ok") else []
        tables.append(
            SchemaTableSummary(
                table_name=name,
                row_count=int(t.get("row_count") or 0),
                columns=columns,
            )
        )
    return SchemaResponse(tables=tables)


@app.get("/api/samples")
async def api_samples() -> List[Dict[str, str]]:
    return get_sample_prompts()


@app.get("/api/history")
async def api_history() -> List[Dict[str, Any]]:
    return get_history()


@app.post("/api/query", response_model=QueryResult)
async def api_query(body: QueryRequest) -> QueryResult:
    agent = AgentOrchestrator(settings=settings)
    return await agent.run(body.question, max_retries=body.max_retries)


@app.post("/api/query/stream")
async def api_query_stream(body: QueryRequest) -> StreamingResponse:
    async def event_generator():
        async for chunk in run_query_stream(body.question, max_retries=body.max_retries):
            yield chunk

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/api/eval/results")
async def api_eval_results() -> Dict[str, Any]:
    """Serve eval_results.json if present (for the Evaluation Dashboard tab)."""
    candidates = [
        Path(__file__).resolve().parents[2] / "eval" / "eval_results.json",
        Path.cwd().parent / "eval" / "eval_results.json",
        Path.cwd() / "eval" / "eval_results.json",
    ]
    for path in candidates:
        if path.exists():
            return json.loads(path.read_text(encoding="utf-8"))
    return {
        "available": False,
        "message": "No eval_results.json yet. Run `python eval/run_eval.py` to generate benchmark data.",
        "summary": None,
        "questions": [],
    }


@app.get("/")
async def root() -> Dict[str, str]:
    return {"service": "QueryMind", "docs": "/docs"}
