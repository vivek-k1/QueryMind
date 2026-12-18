import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { AreaChart, BarChart3, LineChart, Table2, Wand2 } from "lucide-react";
import type { ChartType, QueryResult } from "../types";
import { ChartRenderer } from "./ChartRenderer";
import { SqlInspector } from "./SqlInspector";

interface Props {
  result: QueryResult;
}

function renderInsight(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) => {
    if (p.startsWith("**") && p.endsWith("**")) {
      return (
        <strong key={i} className="font-semibold text-ink">
          {p.slice(2, -2)}
        </strong>
      );
    }
    return <span key={i}>{p}</span>;
  });
}

export function ResultCard({ result }: Props) {
  const [view, setView] = useState<"chart" | "sql">("chart");
  const [chartType, setChartType] = useState<ChartType>(result.chart.chart_type);

  useEffect(() => {
    setChartType(result.chart.chart_type);
    setView("chart");
  }, [result.question, result.chart.chart_type]);

  const switchers = useMemo(
    () =>
      [
        ["bar", BarChart3, "Bar"],
        ["line", LineChart, "Line"],
        ["area", AreaChart, "Area"],
        ["table", Table2, "Table"],
      ] as const,
    []
  );

  if (!result.success) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-xl border border-amber/25 bg-amber/[0.06] p-5"
      >
        <h3 className="text-sm font-semibold text-amber">Query failed</h3>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          {result.error || "Unknown error"}
        </p>
        {result.sql && (
          <div className="mt-4">
            <SqlInspector
              sql={result.sql}
              initialSql={result.initial_sql}
              corrected={result.corrected}
            />
          </div>
        )}
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-4"
    >
      <section className="rounded-xl border border-border bg-surface/90 p-5 backdrop-blur-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">
              Insight
            </div>
            <p className="insight-prose mt-2.5 max-w-3xl text-[15px] leading-7 text-ink/90">
              {renderInsight(result.explanation)}
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Metric label="Rows" value={result.rows.length.toLocaleString()} />
            <Metric label="Latency" value={`${result.latency_ms.toFixed(0)}ms`} />
            {result.corrected && (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber/30 bg-amber/10 px-2.5 py-2 text-[11px] font-medium text-amber">
                <Wand2 size={12} />
                Corrected
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-border bg-surface/90 backdrop-blur-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2 sm:px-4">
          <div className="inline-flex rounded-lg border border-border bg-canvas/50 p-0.5">
            {(
              [
                ["chart", "Visualization"],
                ["sql", "SQL"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setView(key)}
                className={`rounded-md px-3 py-1.5 text-xs transition ${
                  view === key
                    ? "bg-elevated text-ink shadow-sm"
                    : "text-muted hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {view === "chart" && (
            <div className="inline-flex gap-0.5 rounded-lg border border-border p-0.5">
              {switchers.map(([type, Icon, label]) => (
                <button
                  key={type}
                  type="button"
                  title={label}
                  onClick={() => setChartType(type)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs transition ${
                    chartType === type
                      ? "bg-elevated text-ink"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  <Icon size={12} />
                  <span className="hidden sm:inline">{label}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="p-4 sm:p-5">
          {view === "chart" ? (
            <>
              <div className="mb-4 text-sm font-medium tracking-tight text-ink/90">
                {result.chart.title}
              </div>
              <ChartRenderer
                rows={result.rows}
                columns={result.columns}
                chart={result.chart}
                overrideType={chartType}
              />
            </>
          ) : (
            <SqlInspector
              sql={result.sql}
              initialSql={result.initial_sql}
              corrected={result.corrected}
            />
          )}
        </div>
      </section>
    </motion.div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-[4.5rem] rounded-lg border border-border bg-canvas/40 px-2.5 py-2">
      <div className="text-[10px] uppercase tracking-wider text-muted">{label}</div>
      <div className="mt-0.5 font-mono text-xs tabular-nums text-ink">{value}</div>
    </div>
  );
}
