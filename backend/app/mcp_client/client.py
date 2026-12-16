"""MCP tool client — local in-process bridge or stdio MCP server."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Protocol

from app.config import Settings, get_settings


class MCPTools(Protocol):
    async def list_tables(self) -> Dict[str, Any]: ...

    async def get_table_schema(self, table_name: str) -> Dict[str, Any]: ...

    async def execute_readonly_query(self, sql: str) -> Dict[str, Any]: ...

    async def aclose(self) -> None: ...


def _ensure_mcp_server_on_path() -> Path:
    root = Path(__file__).resolve().parents[3]  # repo root
    mcp_dir = root / "mcp_server"
    if str(mcp_dir) not in sys.path:
        sys.path.insert(0, str(mcp_dir))
    return mcp_dir


class LocalMCPTools:
    """Call the same tool implementations the MCP server exposes, in-process."""

    def __init__(self, settings: Settings) -> None:
        import os

        os.environ.setdefault("READONLY_DATABASE_URL", settings.readonly_database_url)
        os.environ.setdefault("STATEMENT_TIMEOUT_MS", str(settings.statement_timeout_ms))
        os.environ.setdefault("DEFAULT_QUERY_LIMIT", str(settings.default_query_limit))
        _ensure_mcp_server_on_path()
        import db as mcp_db  # type: ignore

        self._db = mcp_db

    async def list_tables(self) -> Dict[str, Any]:
        try:
            tables = self._db.list_tables()
            return {"ok": True, "tables": tables}
        except Exception as exc:
            return {"ok": False, "error": str(exc), "tables": []}

    async def get_table_schema(self, table_name: str) -> Dict[str, Any]:
        try:
            schema = self._db.get_table_schema(table_name)
            return {"ok": True, **schema}
        except Exception as exc:
            return {"ok": False, "error": str(exc), "table_name": table_name}

    async def execute_readonly_query(self, sql: str) -> Dict[str, Any]:
        return self._db.execute_readonly_query(sql)

    async def aclose(self) -> None:
        return None


class StdioMCPTools:
    """Spawn mcp_server/server.py and call tools over MCP stdio."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._session = None
        self._cm = None

    async def _ensure(self) -> None:
        if self._session is not None:
            return
        from mcp import ClientSession, StdioServerParameters
        from mcp.client.stdio import stdio_client

        args = self.settings.mcp_server_args.split()
        # Resolve relative path against repo root
        root = Path(__file__).resolve().parents[3]
        resolved_args: List[str] = []
        for a in args:
            p = Path(a)
            if not p.is_absolute():
                cand = (root / a).resolve()
                if cand.exists():
                    resolved_args.append(str(cand))
                    continue
                cand2 = (Path.cwd() / a).resolve()
                if cand2.exists():
                    resolved_args.append(str(cand2))
                    continue
            resolved_args.append(a)

        params = StdioServerParameters(
            command=self.settings.mcp_server_command,
            args=resolved_args,
            env={
                "READONLY_DATABASE_URL": self.settings.readonly_database_url,
                "STATEMENT_TIMEOUT_MS": str(self.settings.statement_timeout_ms),
                "DEFAULT_QUERY_LIMIT": str(self.settings.default_query_limit),
            },
        )
        self._cm = stdio_client(params)
        read, write = await self._cm.__aenter__()
        self._session = ClientSession(read, write)
        await self._session.__aenter__()
        await self._session.initialize()

    async def _call(self, name: str, arguments: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        await self._ensure()
        assert self._session is not None
        result = await self._session.call_tool(name, arguments or {})
        # FastMCP tools return text content with JSON
        texts: List[str] = []
        for block in result.content:
            text = getattr(block, "text", None)
            if text:
                texts.append(text)
        raw = "\n".join(texts) if texts else "{}"
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return {"ok": False, "error": raw, "raw": True}

    async def list_tables(self) -> Dict[str, Any]:
        return await self._call("list_tables")

    async def get_table_schema(self, table_name: str) -> Dict[str, Any]:
        return await self._call("get_table_schema", {"table_name": table_name})

    async def execute_readonly_query(self, sql: str) -> Dict[str, Any]:
        return await self._call("execute_readonly_query", {"sql": sql})

    async def aclose(self) -> None:
        if self._session is not None:
            await self._session.__aexit__(None, None, None)
            self._session = None
        if self._cm is not None:
            await self._cm.__aexit__(None, None, None)
            self._cm = None


_tools: Optional[MCPTools] = None


def get_mcp_tools(settings: Optional[Settings] = None) -> MCPTools:
    global _tools
    if _tools is not None:
        return _tools
    settings = settings or get_settings()
    if settings.mcp_mode.lower() == "stdio":
        _tools = StdioMCPTools(settings)
    else:
        _tools = LocalMCPTools(settings)
    return _tools
