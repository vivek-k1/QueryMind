import type {
  AgentStep,
  EvalResults,
  HistoryItem,
  QueryResult,
  SamplePrompt,
  SchemaTable,
} from "./types";

const API_BASE = import.meta.env.VITE_API_BASE?.replace(/\/$/, "") || "";

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`);
  if (!res.ok) {
    throw new Error(`Request failed: ${res.status}`);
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
