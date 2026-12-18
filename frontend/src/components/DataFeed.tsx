import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  CheckCircle2,
  Download,
  Loader2,
  Table2,
  Upload,
  AlertTriangle,
} from "lucide-react";
import {
  fetchIngestTables,
  previewIngest,
  insertIngestRows,
  uploadIngestCsv,
  type IngestTable,
} from "../api";

type Mode = "paste" | "upload";

export function DataFeed({ onIngested }: { onIngested?: () => void }) {
  const [tables, setTables] = useState<IngestTable[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [tableName, setTableName] = useState("customers");
  const [mode, setMode] = useState<Mode>("paste");
  const [csvText, setCsvText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [truncate, setTruncate] = useState(false);
  const [previewCols, setPreviewCols] = useState<string[]>([]);
  const [previewRows, setPreviewRows] = useState<Record<string, unknown>[]>([]);
  const [previewCount, setPreviewCount] = useState(0);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const selected = useMemo(
    () => tables.find((t) => t.table_name === tableName) || null,
    [tables, tableName]
  );

  const loadMeta = useCallback(async () => {
    setLoadingMeta(true);
    setError(null);
    try {
      const list = await fetchIngestTables();
      setTables(list);
      if (list.length && !list.some((t) => t.table_name === tableName)) {
        setTableName(list[0].table_name);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load ingest tables");
    } finally {
      setLoadingMeta(false);
    }
  }, [tableName]);

  useEffect(() => {
    void loadMeta();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const next = tables.find((t) => t.table_name === tableName);
    setCsvText(next?.sample_csv ? `${next.sample_csv.trimEnd()}\n` : "");
    setPreviewCols([]);
    setPreviewRows([]);
    setPreviewCount(0);
    setWarnings([]);
    setSuccess(null);
    setError(null);
    setFile(null);
  }, [tableName, tables]);

  const requiredCols = useMemo(
    () => (selected?.columns || []).filter((c) => c.required).map((c) => c.column_name),
    [selected]
  );

  const runPreview = async () => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      if (mode === "upload" && file) {
        const text = await file.text();
        const res = await previewIngest(tableName, text);
        setPreviewCols(res.columns);
        setPreviewRows(res.preview_rows);
        setPreviewCount(res.row_count);
        setWarnings(res.warnings || []);
        setCsvText(text);
      } else {
        const res = await previewIngest(tableName, csvText);
        setPreviewCols(res.columns);
        setPreviewRows(res.preview_rows);
        setPreviewCount(res.row_count);
        setWarnings(res.warnings || []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Preview failed");
      setPreviewCols([]);
      setPreviewRows([]);
      setPreviewCount(0);
    } finally {
      setBusy(false);
    }
  };

  const runInsert = async () => {
    if (truncate) {
      const ok = window.confirm(
        `Truncate "${tableName}" (CASCADE) before insert? This deletes existing rows in related tables.`
      );
      if (!ok) return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      let inserted = 0;
      if (mode === "upload" && file && !csvText) {
        const res = await uploadIngestCsv(tableName, file, truncate);
        inserted = res.inserted;
      } else if (mode === "upload" && file) {
        const res = await uploadIngestCsv(tableName, file, truncate);
        inserted = res.inserted;
      } else {
        const res = await insertIngestRows(tableName, csvText, truncate);
        inserted = res.inserted;
      }
      setSuccess(`Inserted ${inserted.toLocaleString()} row(s) into ${tableName}.`);
      await loadMeta();
      onIngested?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Insert failed");
    } finally {
      setBusy(false);
    }
  };

  const downloadSample = () => {
    if (!selected?.sample_csv) return;
    const blob = new Blob([selected.sample_csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${tableName}_sample.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loadingMeta) {
    return (
      <div className="flex items-center gap-2 p-8 text-sm text-muted">
        <Loader2 size={14} className="animate-spin" /> Loading data feed…
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="mx-auto w-full max-w-5xl space-y-5"
    >
      <div>
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">
          Ingest
        </p>
        <h2 className="mt-1 text-xl font-semibold tracking-tight">Feed data</h2>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
          Append CSV rows into your Postgres tables. Analytics queries stay read-only;
          this path uses the write connection.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
        <aside className="space-y-1 rounded-xl border border-border bg-surface/80 p-2 backdrop-blur-sm">
          {tables.map((t) => (
            <button
              key={t.table_name}
              type="button"
              onClick={() => setTableName(t.table_name)}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition ${
                tableName === t.table_name
                  ? "bg-elevated text-ink shadow-sm"
                  : "text-muted hover:bg-elevated/60 hover:text-ink"
              }`}
            >
              <Table2 size={13} className="text-accent/80" />
              <span className="flex-1 truncate font-mono text-xs">{t.table_name}</span>
              <span className="font-mono text-[10px] tabular-nums opacity-70">
                {t.row_count.toLocaleString()}
              </span>
            </button>
          ))}
        </aside>

        <div className="space-y-4">
          <section className="rounded-xl border border-border bg-surface/80 p-4 backdrop-blur-sm sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="font-mono text-sm text-ink">{tableName}</div>
                <p className="mt-1 text-xs text-muted">
                  Required:{" "}
                  {requiredCols.length ? (
                    <span className="font-mono text-ink/80">{requiredCols.join(", ")}</span>
                  ) : (
                    "none (defaults / serials OK)"
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={downloadSample}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted transition hover:bg-elevated hover:text-ink"
              >
                <Download size={12} /> Sample CSV
              </button>
            </div>

            {selected && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {selected.columns
                  .filter((c) => c.insertable)
                  .map((c) => (
                    <span
                      key={c.column_name}
                      className={`rounded-md border px-2 py-0.5 font-mono text-[10px] ${
                        c.required
                          ? "border-accent/30 bg-accent/10 text-accent"
                          : "border-border text-muted"
                      }`}
                    >
                      {c.column_name}
                      {c.required ? " *" : ""}
                    </span>
                  ))}
              </div>
            )}

            <div className="mt-4 inline-flex rounded-lg border border-border bg-canvas/40 p-0.5">
              {(
                [
                  ["paste", "Paste CSV"],
                  ["upload", "Upload file"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setMode(key)}
                  className={`rounded-md px-3 py-1.5 text-xs transition ${
                    mode === key ? "bg-elevated text-ink shadow-sm" : "text-muted hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="mt-3">
              {mode === "paste" ? (
                <textarea
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  rows={10}
                  spellCheck={false}
                  className="w-full resize-y rounded-xl border border-border bg-canvas/40 px-3 py-2.5 font-mono text-xs leading-relaxed outline-none focus:border-accent/40"
                  placeholder="column_a,column_b&#10;value1,value2"
                />
              ) : (
                <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-canvas/30 px-4 py-10 text-center transition hover:border-accent/40 hover:bg-canvas/50">
                  <Upload size={18} className="text-muted" />
                  <span className="text-sm text-ink/90">
                    {file ? file.name : "Drop a CSV or click to browse"}
                  </span>
                  <span className="text-xs text-muted">UTF-8 CSV · max 5MB · 5000 rows</span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                </label>
              )}
            </div>

            <label className="mt-3 flex items-center gap-2 text-xs text-muted">
              <input
                type="checkbox"
                checked={truncate}
                onChange={(e) => setTruncate(e.target.checked)}
                className="rounded border-border"
              />
              Truncate table before insert (CASCADE — destructive)
            </label>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || (mode === "paste" ? !csvText.trim() : !file)}
                onClick={() => void runPreview()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium transition hover:bg-elevated disabled:opacity-40"
              >
                {busy ? <Loader2 size={13} className="animate-spin" /> : null}
                Preview
              </button>
              <button
                type="button"
                disabled={busy || (mode === "paste" ? !csvText.trim() : !file)}
                onClick={() => void runInsert()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-ink px-3 text-xs font-medium text-canvas transition hover:opacity-90 disabled:opacity-40 dark:bg-white dark:text-black"
              >
                {busy ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                Insert into {tableName}
              </button>
            </div>
          </section>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-amber/25 bg-amber/[0.06] px-4 py-3 text-sm text-amber">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="flex items-start gap-2 rounded-xl border border-success/25 bg-success/10 px-4 py-3 text-sm text-success">
              <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
              <span>{success}</span>
            </div>
          )}

          {previewCount > 0 && (
            <section className="overflow-hidden rounded-xl border border-border bg-surface/80 backdrop-blur-sm">
              <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
                <div className="text-sm font-medium">
                  Preview{" "}
                  <span className="font-mono text-xs text-muted">
                    {previewCount} row{previewCount === 1 ? "" : "s"}
                  </span>
                </div>
                {warnings[0] && (
                  <span className="max-w-md truncate text-[11px] text-muted">{warnings[0]}</span>
                )}
              </div>
              <div className="overflow-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="bg-canvas/50 text-[11px] uppercase tracking-wide text-muted">
                    <tr>
                      {previewCols.map((c) => (
                        <th key={c} className="px-3 py-2 font-mono font-medium">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.map((row, i) => (
                      <tr key={i} className="border-t border-border">
                        {previewCols.map((c) => (
                          <td key={c} className="px-3 py-1.5 font-mono text-xs tabular-nums">
                            {row[c] == null ? "—" : String(row[c])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <p className="text-[11px] leading-relaxed text-muted">
            Tip: insert parents first (<span className="font-mono">regions</span> →{" "}
            <span className="font-mono">categories</span> →{" "}
            <span className="font-mono">customers</span> /{" "}
            <span className="font-mono">products</span> →{" "}
            <span className="font-mono">orders</span> →{" "}
            <span className="font-mono">order_items</span>) so foreign keys resolve.
          </p>
        </div>
      </div>
    </motion.div>
  );
}
