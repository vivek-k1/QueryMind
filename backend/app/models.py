from __future__ import annotations

from enum import Enum
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field


class ChartType(str, Enum):
    bar = "bar"
    line = "line"
    area = "area"
    pie = "pie"
    table = "table"


class QueryRequest(BaseModel):
    question: str = Field(..., min_length=3, max_length=2000)
    max_retries: Optional[int] = Field(default=None, ge=0, le=5)
    session_id: Optional[str] = None


class ChartConfig(BaseModel):
    chart_type: ChartType = ChartType.bar
    x_key: Optional[str] = None
    y_keys: List[str] = Field(default_factory=list)
    title: str = ""
    unit: Optional[str] = None


class AttemptLog(BaseModel):
    attempt_number: int
    sql: str
    error: Optional[str] = None
    status: Literal["success", "error", "empty"]
    latency_ms: float
    row_count: int = 0


class AgentStep(BaseModel):
    step: str
    status: Literal["running", "done", "error", "retry"]
    message: str
    detail: Optional[Dict[str, Any]] = None


class QueryResult(BaseModel):
    question: str
    explanation: str
    sql: str
    initial_sql: Optional[str] = None
    corrected: bool = False
    chart: ChartConfig
    columns: List[str] = Field(default_factory=list)
    rows: List[Dict[str, Any]] = Field(default_factory=list)
    attempts: List[AttemptLog] = Field(default_factory=list)
    steps: List[AgentStep] = Field(default_factory=list)
    latency_ms: float = 0
    success: bool = True
    error: Optional[str] = None


class SchemaTableSummary(BaseModel):
    table_name: str
    row_count: int
    columns: List[Dict[str, Any]] = Field(default_factory=list)


class SchemaResponse(BaseModel):
    tables: List[SchemaTableSummary]


class HistoryItem(BaseModel):
    id: str
    question: str
    success: bool
    chart_type: Optional[str] = None
    created_at: str
    explanation: Optional[str] = None


class SamplePrompt(BaseModel):
    title: str
    question: str
    category: str
