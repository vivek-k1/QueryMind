import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BarChart3, Database, MessageSquare } from "lucide-react";
import {
  fetchHistory,
  fetchSamples,
  fetchSchema,
  streamQuery,
} from "./api";
import { CommandBar } from "./components/CommandBar";
import { DataFeed } from "./components/DataFeed";
import { EvalDashboard } from "./components/EvalDashboard";
import { ReasoningTrace } from "./components/ReasoningTrace";
import { ResultCard } from "./components/ResultCard";
import { Sidebar } from "./components/Sidebar";
import type { AgentStep, HistoryItem, QueryResult, SamplePrompt, SchemaTable } from "./types";

type WorkspaceTab = "query" | "data" | "eval";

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
    <div className="qm-shell relative flex h-screen overflow-hidden text-ink">
      <div className="relative z-[1] flex h-full w-full">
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
          <header
            className={`relative z-10 flex items-center justify-between px-4 sm:px-6 ${
              docked || tab !== "query"
                ? "border-b border-border bg-canvas/50 backdrop-blur-md"
                : ""
            } ${!sidebarOpen ? "pl-14" : ""} py-2.5`}
          >
            <div className="inline-flex rounded-lg border border-border bg-surface/60 p-0.5 backdrop-blur-sm">
              <TabButton
                active={tab === "query"}
                onClick={() => setTab("query")}
                icon={<MessageSquare size={12} />}
                label="Workspace"
              />
              <TabButton
                active={tab === "data"}
                onClick={() => setTab("data")}
                icon={<Database size={12} />}
                label="Data"
              />
              <TabButton
                active={tab === "eval"}
                onClick={() => setTab("eval")}
                icon={<BarChart3 size={12} />}
                label="Evaluation"
              />
            </div>

            <div className="flex items-center gap-2">
              <StatusPill
                ok={tables.length > 0}
                label={tables.length ? "Postgres connected" : "Schema offline"}
              />
            </div>
          </header>

          <AnimatePresence mode="wait">
            {tab === "eval" ? (
              <motion.div
                key="eval"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.25 }}
                className="flex-1 overflow-y-auto p-4 sm:p-6"
              >
                <div className="mx-auto max-w-5xl">
                  <EvalDashboard />
                </div>
              </motion.div>
            ) : tab === "data" ? (
              <motion.div
                key="data"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.25 }}
                className="flex-1 overflow-y-auto p-4 sm:p-6"
              >
                <DataFeed onIngested={() => void refreshMeta()} />
              </motion.div>
            ) : (
              <motion.div
                key="query"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex flex-1 flex-col overflow-hidden"
              >
                <CommandBar
                  value={question}
                  onChange={setQuestion}
                  onSubmit={() => void runQuery()}
                  onPickSample={(q) => void runQuery(q)}
                  samples={samples}
                  loading={loading}
                  docked={docked}
                />

                {docked && (
                  <div className="flex-1 overflow-y-auto">
                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                      className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-5 sm:px-6 sm:py-6"
                    >
                      {question && (
                        <p className="text-sm text-muted">
                          <span className="text-ink/50">Query</span>
                          <span className="mx-2 text-border">/</span>
                          <span className="text-ink/90">{question}</span>
                        </p>
                      )}
                      <ReasoningTrace steps={steps} loading={loading} />
                      {error && (
                        <div className="rounded-xl border border-amber/25 bg-amber/[0.06] px-4 py-3 text-sm text-amber">
                          {error}
                        </div>
                      )}
                      {result && <ResultCard result={result} />}
                    </motion.div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>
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
        active ? "bg-elevated text-ink shadow-sm" : "text-muted hover:text-ink"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function StatusPill({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/50 px-2.5 py-1 text-[11px] text-muted backdrop-blur-sm">
      <span className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-success" : "bg-amber"}`} />
      <span className="hidden sm:inline">{label}</span>
    </div>
  );
}
