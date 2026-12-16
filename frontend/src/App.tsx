import { useCallback, useEffect, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { BarChart3, MessageSquare } from "lucide-react";
import {
  fetchHistory,
  fetchSamples,
  fetchSchema,
  streamQuery,
} from "./api";
import { CommandBar } from "./components/CommandBar";
import { EvalDashboard } from "./components/EvalDashboard";
import { ReasoningTrace } from "./components/ReasoningTrace";
import { ResultCard } from "./components/ResultCard";
import { Sidebar } from "./components/Sidebar";
import type { AgentStep, HistoryItem, QueryResult, SamplePrompt, SchemaTable } from "./types";

type WorkspaceTab = "query" | "eval";

export default function App() {
  const [dark, setDark] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [tab, setTab] = useState<WorkspaceTab>("query");
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [result, setResult] = useState<QueryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tables, setTables] = useState<SchemaTable[]>([]);
  const [samples, setSamples] = useState<SamplePrompt[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  const refreshMeta = useCallback(async () => {
    try {
      const [schema, sampleList, hist] = await Promise.all([
        fetchSchema().catch(() => [] as SchemaTable[]),
        fetchSamples().catch(() => [] as SamplePrompt[]),
        fetchHistory().catch(() => [] as HistoryItem[]),
      ]);
      setTables(schema);
      setSamples(sampleList);
      setHistory(hist);
    } catch {
      /* sidebar degrades gracefully */
    }
  }, []);

  useEffect(() => {
    void refreshMeta();
  }, [refreshMeta]);

  const runQuery = async (q?: string) => {
    const text = (q ?? question).trim();
    if (!text || loading) return;
    setQuestion(text);
    setTab("query");
    setLoading(true);
    setError(null);
    setSteps([]);
    setResult(null);

    await streamQuery(text, {
      onStep: (step) => setSteps((prev) => [...prev, step]),
      onResult: (res) => {
        setResult(res);
        setLoading(false);
        void refreshMeta();
      },
      onError: (message) => {
        setError(message);
        setLoading(false);
      },
    });
  };

  const docked = !!result || loading || steps.length > 0;

  return (
    <div className="flex h-screen overflow-hidden bg-canvas text-ink">
      <Sidebar
        open={sidebarOpen}
        onToggle={() => setSidebarOpen((v) => !v)}
        tables={tables}
        samples={samples}
        history={history}
        dark={dark}
        onThemeToggle={() => setDark((v) => !v)}
        onSelectQuestion={(q) => {
          setQuestion(q);
          void runQuery(q);
        }}
      />

      <main className="relative flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between border-b border-border px-4 py-2 sm:px-6">
          <div className="flex gap-1">
            <TabButton
              active={tab === "query"}
              onClick={() => setTab("query")}
              icon={<MessageSquare size={13} />}
              label="Workspace"
            />
            <TabButton
              active={tab === "eval"}
              onClick={() => setTab("eval")}
              icon={<BarChart3 size={13} />}
              label="Evaluation"
            />
          </div>
          <div className="font-mono text-[11px] tabular-nums text-muted">
            {tables.length ? `${tables.length} tables` : "schema offline"}
          </div>
        </div>

        {tab === "eval" ? (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            <EvalDashboard />
          </div>
        ) : (
          <div className="flex flex-1 flex-col overflow-hidden">
            <CommandBar
              value={question}
              onChange={setQuestion}
              onSubmit={() => void runQuery()}
              loading={loading}
              docked={docked}
            />

            <div className="flex-1 overflow-y-auto">
              {!docked ? (
                <EmptyHints
                  samples={samples}
                  onPick={(q) => {
                    setQuestion(q);
                    void runQuery(q);
                  }}
                />
              ) : (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-6 sm:px-6"
                >
                  <ReasoningTrace steps={steps} loading={loading} />
                  {error && (
                    <div className="rounded-xl border border-amber/30 bg-amber/5 px-4 py-3 text-sm text-amber">
                      {error}
                    </div>
                  )}
                  {result && <ResultCard result={result} />}
                </motion.div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs transition ${
        active
          ? "border border-border bg-elevated text-ink"
          : "text-muted hover:text-ink"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function EmptyHints({
  samples,
  onPick,
}: {
  samples: SamplePrompt[];
  onPick: (q: string) => void;
}) {
  const picks = samples.slice(0, 4);
  if (!picks.length) return null;
  return (
    <div className="mx-auto grid w-full max-w-2xl grid-cols-1 gap-2 px-4 pb-16 pt-8 sm:grid-cols-2">
      {picks.map((s) => (
        <button
          key={s.title}
          type="button"
          onClick={() => onPick(s.question)}
          className="rounded-xl border border-border bg-surface/70 px-4 py-3 text-left transition hover:bg-elevated"
        >
          <div className="text-[10px] uppercase tracking-wider text-muted">{s.category}</div>
          <div className="mt-1 text-sm">{s.question}</div>
        </button>
      ))}
    </div>
  );
}
