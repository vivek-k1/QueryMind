import type {
  AgentStep,
  EvalResults,
  HistoryItem,
  QueryResult,
  SamplePrompt,
  SchemaTable,
} from "./types";

const API_BASE = import.meta.env.VITE_API_BASE?.replace(/\/$/, "") || "";

export interface IngestColumn {
  column_name: string;
  data_type: string;
  required: boolean;
  insertable: boolean;
  is_serial?: boolean;
  is_generated?: boolean;
}

export interface IngestTable {
  table_name: string;
  row_count: number;
  columns: IngestColumn[];
  sample_csv: string;
}

async function readError(res: Response): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.detail === "string") return data.detail;
    if (Array.isArray(data?.detail)) {
      return data.detail.map((d: { msg?: string }) => d.msg || JSON.stringify(d)).join("; ");
    }
    return JSON.stringify(data);
  } catch {
    return `Request failed: ${res.status}`;
  }
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`);
  if (!res.ok) {
    throw new Error(await readError(res));
  }
  return res.json() as Promise<T>;
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(await readError(res));
  }
  return res.json() as Promise<T>;
}

export async function fetchSchema(): Promise<SchemaTable[]> {
  const data = await getJson<{ tables: SchemaTable[] }>("/api/schema");
  return data.tables;
}

export async function fetchSamples(): Promise<SamplePrompt[]> {
  return getJson("/api/samples");
}

export async function fetchHistory(): Promise<HistoryItem[]> {
  return getJson("/api/history");
}

export async function fetchEvalResults(): Promise<EvalResults> {
  return getJson("/api/eval/results");
}

export async function fetchIngestTables(): Promise<IngestTable[]> {
  const data = await getJson<{ ok: boolean; tables: IngestTable[] }>("/api/ingest/tables");
  return data.tables;
}

export async function previewIngest(tableName: string, csvText: string) {
  return postJson<{
    ok: boolean;
    table_name: string;
    columns: string[];
    row_count: number;
    preview_rows: Record<string, unknown>[];
    warnings: string[];
  }>("/api/ingest/preview", { table_name: tableName, csv_text: csvText });
}

export async function insertIngestRows(
  tableName: string,
  csvText: string,
  truncate = false
) {
  return postJson<{
    ok: boolean;
    table_name: string;
    inserted: number;
    truncated: boolean;
  }>("/api/ingest/rows", {
    table_name: tableName,
    csv_text: csvText,
    truncate,
  });
}

export async function uploadIngestCsv(
  tableName: string,
  file: File,
  truncate = false
) {
  const form = new FormData();
  form.append("table_name", tableName);
  form.append("truncate", String(truncate));
  form.append("file", file);
  const res = await fetch(`${API_BASE}/api/ingest/upload`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    throw new Error(await readError(res));
  }
  return res.json() as Promise<{
    ok: boolean;
    table_name: string;
    inserted: number;
    truncated: boolean;
    filename?: string;
  }>;
}

export async function streamQuery(
  question: string,
  handlers: {
    onStep: (step: AgentStep) => void;
    onResult: (result: QueryResult) => void;
    onError: (message: string) => void;
  },
  maxRetries?: number
): Promise<void> {
  const res = await fetch(`${API_BASE}/api/query/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      question,
      max_retries: maxRetries ?? null,
    }),
  });

  if (!res.ok || !res.body) {
    handlers.onError(`Stream failed (${res.status})`);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";

    for (const part of parts) {
      const lines = part.split("\n");
      let event = "message";
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
      }
      if (!dataLines.length) continue;
      const payload = JSON.parse(dataLines.join("\n"));
      if (event === "step") handlers.onStep(payload as AgentStep);
      else if (event === "result") handlers.onResult(payload as QueryResult);
      else if (event === "error") handlers.onError(payload.message || "Unknown error");
    }
  }
}
