from __future__ import annotations

from functools import lru_cache
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    readonly_database_url: str = (
        "postgresql://querymind_readonly:readonly_dev@localhost:5432/querymind"
    )
    # Write URL for Data Feed ingest (never expose to the query/MCP path)
    database_url: str = (
        "postgresql://querymind:querymind_dev@localhost:5432/querymind"
    )
    openai_api_key: str = ""
    openai_base_url: str = "https://api.openai.com/v1"
    openai_model: str = "gpt-4o-mini"

    mcp_mode: str = "local"  # local | stdio
    mcp_server_command: str = "python"
    mcp_server_args: str = "../mcp_server/server.py"

    max_retries: int = 3
    statement_timeout_ms: int = 10000
    default_query_limit: int = 500
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
