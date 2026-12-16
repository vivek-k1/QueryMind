import { useMemo, useState } from "react";
import { BarChart3, LineChart, AreaChart, Table2 } from "lucide-react";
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
      return <strong key={i}>{p.slice(2, -2)}</strong>;
    }
    return <span key={i}>{p}</span>;
  });
}

export function ResultCard({ result }: Props) {
  const [view, setView] = useState<"chart" | "sql">("chart");
  const [chartType, setChartType] = useState<ChartType>(result.chart.chart_type);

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
      <div className="rounded-xl border border-amber/30 bg-amber/5 p-5">
        <h3 className="text-sm font-semibold text-amber">Query failed</h3>
        <p className="mt-2 text-sm text-muted">{result.error || "Unknown error"}</p>
        {result.sql && (
          <div className="mt-4">
            <SqlInspector sql={result.sql} initialSql={result.initial_sql} corrected={result.corrected} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-surface p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-muted">Executive insight</div>
            <p className="insight-prose mt-2 max-w-3xl text-sm leading-relaxed text-ink/90">
              {renderInsight(result.explanation)}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1 font-mono text-[11px] tabular-nums text-muted">
            <span>{result.rows.length} rows</span>
            <span>{result.latency_ms.toFixed(0)} ms</span>
            {result.corrected && <span className="text-amber">self-corrected</span>}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => setView("chart")}
              className={`rounded-md px-2.5 py-1 text-xs ${
                view === "chart" ? "border border-border bg-elevated" : "text-muted"
              }`}
            >
              Visualization
            </button>
            <button
              type="button"
              onClick={() => setView("sql")}
              className={`rounded-md px-2.5 py-1 text-xs ${
                view === "sql" ? "border border-border bg-elevated" : "text-muted"
              }`}
            >
              SQL inspector
            </button>
          </div>
          {view === "chart" && (
            <div className="flex gap-1">
              {switchers.map(([type, Icon, label]) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setChartType(type)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs ${
                    chartType === type
                      ? "border border-border bg-elevated text-ink"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  <Icon size={12} />
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="p-4">
          {view === "chart" ? (
            <>
              <div className="mb-3 text-sm font-medium">{result.chart.title}</div>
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
      </div>
    </div>
  );
}
