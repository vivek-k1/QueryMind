import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Cell,
} from "recharts";
import { fetchEvalResults } from "../api";
import type { EvalResults, EvalQuestionResult } from "../types";
import { RefreshCw } from "lucide-react";

export function EvalDashboard() {
  const [data, setData] = useState<EvalResults | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<EvalQuestionResult | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetchEvalResults();
      setData(res);
      setSelected(res.questions?.[0] || null);
    } catch {
      setData({ available: false, message: "Failed to load evaluation results.", questions: [] });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading) {
    return <div className="p-8 text-sm text-muted">Loading evaluation dashboard…</div>;
  }

  if (!data?.summary) {
    return (
      <div className="rounded-xl border border-border bg-surface/80 p-6 backdrop-blur-sm">
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">Benchmark</p>
        <h2 className="mt-2 text-xl font-semibold tracking-tight">Evaluation dashboard</h2>
        <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted">
          {data?.message || "Run the eval harness to populate this view."}
        </p>
        <pre className="mt-5 overflow-auto rounded-lg border border-border bg-canvas/50 p-3 font-mono text-xs text-ink/80">
          cd eval && python run_eval.py
        </pre>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-4 inline-flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-xs text-muted transition hover:bg-elevated hover:text-ink"
        >
          <RefreshCw size={12} /> Refresh
        </button>
      </div>
    );
  }

  const summary = data.summary;
  const accuracyData = [
    { name: "Baseline (Pass@1)", value: +(summary.baseline_accuracy * 100).toFixed(1) },
    { name: "Self-correction", value: +(summary.corrected_accuracy * 100).toFixed(1) },
  ];
  const breakdown = Object.entries(summary.error_breakdown || {}).map(([name, value]) => ({
    name,
    value,
  }));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Evaluation dashboard</h2>
          <p className="text-sm text-muted">
            {summary.total_questions} questions · lift{" "}
            <span className="font-mono tabular-nums text-success">
              +{(summary.lift_pp * 100).toFixed(1)} pp
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-1.5 text-xs"
        >
          <RefreshCw size={12} /> Refresh
        </button>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-surface p-4">
          <div className="mb-2 text-sm font-medium">Accuracy before vs after</div>
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={accuracyData}>
                <CartesianGrid stroke="var(--qm-border)" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: "var(--qm-muted)" }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: "var(--qm-muted)" }} />
                <Tooltip
                  contentStyle={{
                    background: "var(--qm-elevated)",
                    border: "1px solid var(--qm-border)",
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                  {accuracyData.map((_, i) => (
                    <Cell key={i} fill={i === 0 ? "var(--qm-chart-3)" : "var(--qm-chart-2)"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4">
          <div className="mb-2 text-sm font-medium">Errors fixed by self-correction</div>
          <div className="h-64">
            {breakdown.length ? (
              <ResponsiveContainer>
                <BarChart data={breakdown}>
                  <CartesianGrid stroke="var(--qm-border)" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: "var(--qm-muted)" }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "var(--qm-muted)" }} />
                  <Tooltip
                    contentStyle={{
                      background: "var(--qm-elevated)",
                      border: "1px solid var(--qm-border)",
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="value" fill="var(--qm-chart-1)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-muted">
                No correction events recorded.
              </div>
            )}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums text-muted">
            <div>avg retries: {summary.avg_retries.toFixed(2)}</div>
            <div>avg latency (corr): {summary.avg_latency_ms_corrected.toFixed(0)} ms</div>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <div className="rounded-xl border border-border bg-surface">
          <div className="border-b border-border px-4 py-2 text-sm font-medium">Per-question trace</div>
          <div className="max-h-96 overflow-auto">
            {(data.questions || []).map((q) => (
              <button
                key={q.id}
                type="button"
                onClick={() => setSelected(q)}
                className={`flex w-full items-start gap-3 border-b border-border px-4 py-3 text-left hover:bg-elevated/60 ${
                  selected?.id === q.id ? "bg-elevated" : ""
                }`}
              >
                <span className="mt-1 flex gap-1">
                  <Dot ok={q.baseline_pass} />
                  <Dot ok={q.corrected_pass} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs">{q.question}</div>
                  <div className="mt-1 font-mono text-[10px] text-muted">
                    retries {q.retries_used} · {q.error_type || "ok"}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4">
          {selected ? (
            <>
              <div className="text-sm font-medium">{selected.question}</div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <Stat label="Baseline" ok={selected.baseline_pass} ms={selected.latency_ms_baseline} />
                <Stat label="Corrected" ok={selected.corrected_pass} ms={selected.latency_ms_corrected} />
              </div>
              {selected.baseline_error && (
                <p className="mt-3 text-xs text-amber">Baseline: {selected.baseline_error}</p>
              )}
              {selected.corrected_sql && (
                <pre className="mt-3 max-h-64 overflow-auto rounded-lg border border-border bg-elevated p-3 font-mono text-[11px]">
                  {selected.corrected_sql}
                </pre>
              )}
            </>
          ) : (
            <p className="text-sm text-muted">Select a question.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function Dot({ ok }: { ok: boolean }) {
  return <span className={`mt-0.5 h-2 w-2 rounded-full ${ok ? "bg-success" : "bg-amber"}`} />;
}

function Stat({ label, ok, ms }: { label: string; ok: boolean; ms: number }) {
  return (
    <div className="rounded-lg border border-border px-3 py-2">
      <div className="text-[10px] uppercase tracking-wide text-muted">{label}</div>
      <div className={`mt-1 text-sm font-medium ${ok ? "text-success" : "text-amber"}`}>
        {ok ? "Pass" : "Fail"}
      </div>
      <div className="font-mono text-[10px] tabular-nums text-muted">{ms.toFixed(0)} ms</div>
    </div>
  );
}
