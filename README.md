# QueryMind

Natural-language → SQL analytics agent for PostgreSQL.

QueryMind inspects schema via an MCP (Model Context Protocol) server, generates read-only SQL, **self-corrects** failed queries (up to 3 retries), streams a live reasoning trace over SSE, and renders interactive Recharts visualizations with plain-English insights.

## Architecture

| Layer | Stack |
|---|---|
| `/db` | PostgreSQL 16 (Docker Compose), read-only role, seed script |
| `/mcp_server` | Python MCP SDK — `list_tables`, `get_table_schema`, `execute_readonly_query` |
| `/backend` | FastAPI + Asyncio + SSE agent orchestration |
| `/frontend` | React 18, TypeScript, Vite, Tailwind, Recharts, Framer Motion |
| `/eval` | 50-question benchmark (Pass@1 vs self-correction) |

**Security:** DB role has `SELECT` only. Application guardrails reject non-`SELECT`, multi-statement SQL, inject `LIMIT 500`, and enforce a 10s `statement_timeout`.

## Quick start

### Prerequisites

- Docker Desktop / Docker Compose
- Python 3.11+
- Node.js 18+
- An OpenAI-compatible API key

### 1. Database

```bash
cd db
cp .env.example .env
docker compose up -d
pip install -r requirements.txt
python seed_data.py
```

Seed creates ~14 months of e-commerce/SaaS data across `regions`, `categories`, `products`, `customers`, `orders`, and `order_items`.

### 2. MCP server (optional standalone)

The API defaults to **in-process** MCP tools (`MCP_MODE=local`). To run the MCP server over stdio:

```bash
cd mcp_server
cp .env.example .env
pip install -r requirements.txt
python server.py
```

Guardrail unit tests (no DB required):

```bash
python test_guardrails.py
```

### 3. Backend API

```bash
cd backend
cp .env.example .env
# Edit .env and set OPENAI_API_KEY
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Health check: [http://127.0.0.1:8000/health](http://127.0.0.1:8000/health)

Key endpoints:

- `POST /api/query` — synchronous agent run
- `POST /api/query/stream` — SSE stream (`step` + `result` events)
- `GET /api/schema` — schema explorer payload
- `GET /api/ingest/tables` — writable tables for Data Feed
- `POST /api/ingest/preview` · `POST /api/ingest/rows` · `POST /api/ingest/upload` — CSV ingest
- `GET /api/eval/results` — serves `eval/eval_results.json` when present

The UI **Data** tab lets you paste or upload CSV into `regions`, `categories`, `customers`, `products`, `orders`, and `order_items`. Analytics queries stay on the read-only role; ingest uses `DATABASE_URL`.

### 4. Frontend

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). Vite proxies `/api` to the backend.

### 5. Evaluation harness

Requires a seeded DB and `OPENAI_API_KEY` (same as backend).

```bash
cd eval
cp .env.example .env   # or reuse backend/.env
pip install -r requirements.txt

# Validate golden SQL only
python run_eval.py --validate-only

# Full 50-question before/after benchmark
python run_eval.py

# Smoke a subset
python run_eval.py --limit 5
```

Outputs:

- `eval/eval_results.json` — consumed by the Evaluation dashboard tab
- `eval/eval_report.md` — Markdown accuracy report

## Environment variables

See per-package `.env.example` files. Common settings:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Admin URL for seeding (`querymind` user) |
| `READONLY_DATABASE_URL` | App/MCP query URL (`querymind_readonly`) |
| `OPENAI_API_KEY` | LLM key |
| `OPENAI_MODEL` | Default `gpt-4o-mini` |
| `MCP_MODE` | `local` (default) or `stdio` |
| `MAX_RETRIES` | Self-correction attempts (default `3`) |
| `STATEMENT_TIMEOUT_MS` | Query timeout (default `10000`) |
| `DEFAULT_QUERY_LIMIT` | Safety cap (default `500`) |
| `VITE_API_BASE` | Frontend API origin (empty = same-origin / proxy) |

## Agent loop

1. **Schema discovery** — `list_tables` + `get_table_schema` for core tables  
2. **SQL generation** — LLM returns SQL + chart config  
3. **Execute & self-correct** — on Postgres/guardrail/empty errors, feed exact error + SQL + schema back (max 3 retries); every attempt is logged  
4. **Synthesis** — insight text + Recharts config  

## Sample prompts

- Which products lost sales last month compared to the prior month?
- Top 5 regions by revenue growth QoQ
- Average order value by sales channel over the last 90 days
- What is the customer plan mix by region?

## Project layout

```
db/           docker-compose.yml, init_readonly.sql, seed_data.py
mcp_server/   FastMCP tools + SQL guardrails
backend/      FastAPI app, orchestrator, SSE
frontend/     React UI (workspace + evaluation dashboard)
eval/         questions.json (50), run_eval.py
```

## License

MIT
