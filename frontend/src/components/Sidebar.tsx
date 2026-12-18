import { useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ChevronDown,
  ChevronRight,
  Database,
  History,
  PanelLeftClose,
  PanelLeftOpen,
  Sparkles,
  Table2,
} from "lucide-react";
import type { HistoryItem, SamplePrompt, SchemaTable } from "../types";
import { ThemeToggle } from "./ThemeToggle";

interface Props {
  open: boolean;
  onToggle: () => void;
  tables: SchemaTable[];
  samples: SamplePrompt[];
  history: HistoryItem[];
  dark: boolean;
  onThemeToggle: () => void;
  onSelectQuestion: (q: string) => void;
}

function TypeBadge({ type }: { type: string }) {
  const short = type
    .replace("character varying", "varchar")
    .replace("timestamp with time zone", "timestamptz")
    .replace("timestamp without time zone", "timestamp");
  return (
    <span className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-muted">
      {short}
    </span>
  );
}

export function Sidebar({
  open,
  onToggle,
  tables,
  samples,
  history,
  dark,
  onThemeToggle,
  onSelectQuestion,
}: Props) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [section, setSection] = useState<"schema" | "prompts" | "history">("schema");

  const sortedTables = useMemo(
    () => [...tables].sort((a, b) => a.table_name.localeCompare(b.table_name)),
    [tables]
  );

  const totalRows = useMemo(
    () => sortedTables.reduce((n, t) => n + (t.row_count || 0), 0),
    [sortedTables]
  );

  return (
    <>
      <AnimatePresence initial={false}>
        {open && (
          <motion.aside
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 292, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-20 flex h-full shrink-0 flex-col overflow-hidden border-r border-border bg-surface/90 backdrop-blur-md"
          >
            <div className="flex items-center justify-between px-3.5 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-accent/25 to-accent/5 text-accent ring-1 ring-accent/20">
                  <Sparkles size={14} />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold tracking-tight">QueryMind</div>
                  <div className="flex items-center gap-1.5 text-[11px] text-muted">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        tables.length ? "bg-success" : "bg-amber"
                      }`}
                    />
                    {tables.length ? `${tables.length} tables` : "Offline"}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <ThemeToggle dark={dark} onToggle={onThemeToggle} />
                <button
                  type="button"
                  onClick={onToggle}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted transition hover:bg-elevated hover:text-ink"
                  aria-label="Collapse sidebar"
                >
                  <PanelLeftClose size={15} />
                </button>
              </div>
            </div>

            <div className="mx-3 mb-2 inline-flex rounded-lg border border-border bg-canvas/40 p-0.5">
              {(
                [
                  ["schema", Database, "Schema"],
                  ["prompts", Sparkles, "Prompts"],
                  ["history", History, "History"],
                ] as const
              ).map(([key, Icon, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSection(key)}
                  className={`flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1.5 text-[11px] transition ${
                    section === key
                      ? "bg-elevated text-ink shadow-sm"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  <Icon size={12} />
                  {label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto px-2 pb-3">
              {section === "schema" && (
                <div className="space-y-0.5">
                  {sortedTables.length > 0 && (
                    <p className="px-2 py-1.5 font-mono text-[10px] tabular-nums text-muted">
                      {totalRows.toLocaleString()} rows indexed
                    </p>
                  )}
                  {sortedTables.map((t) => {
                    const isOpen = !!expanded[t.table_name];
                    return (
                      <div key={t.table_name} className="rounded-lg">
                        <button
                          type="button"
                          className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left transition hover:bg-elevated/70"
                          onClick={() =>
                            setExpanded((s) => ({ ...s, [t.table_name]: !s[t.table_name] }))
                          }
                        >
                          <span className="text-muted">
                            {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                          </span>
                          <Table2 size={13} className="text-accent/80" />
                          <span className="flex-1 truncate font-mono text-[12px]">
                            {t.table_name}
                          </span>
                          <span className="font-mono text-[10px] tabular-nums text-muted">
                            {t.row_count.toLocaleString()}
                          </span>
                        </button>
                        <AnimatePresence>
                          {isOpen && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              className="overflow-hidden"
                            >
                              <div className="mb-1 ml-6 space-y-0.5 border-l border-border py-1 pl-2.5">
                                {t.columns.map((c) => (
                                  <div
                                    key={c.column_name}
                                    className="flex items-center justify-between gap-2 py-0.5"
                                  >
                                    <span className="truncate font-mono text-[11px] text-ink/80">
                                      {c.column_name}
                                    </span>
                                    <TypeBadge type={c.data_type} />
                                  </div>
                                ))}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
                  {!sortedTables.length && (
                    <p className="px-2 py-3 text-xs leading-relaxed text-muted">
                      Schema unavailable. Confirm Postgres is running and seeded.
                    </p>
                  )}
                </div>
              )}

              {section === "prompts" && (
                <div className="space-y-1">
                  {samples.map((s) => (
                    <button
                      key={s.title}
                      type="button"
                      onClick={() => onSelectQuestion(s.question)}
                      className="w-full rounded-lg px-2.5 py-2 text-left transition hover:bg-elevated/80"
                    >
                      <div className="text-[10px] uppercase tracking-[0.12em] text-muted">
                        {s.category}
                      </div>
                      <div className="mt-0.5 text-[13px] font-medium tracking-tight">{s.title}</div>
                      <div className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted">
                        {s.question}
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {section === "history" && (
                <div className="space-y-0.5">
                  {history.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => onSelectQuestion(h.question)}
                      className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition hover:bg-elevated/80"
                    >
                      <span
                        className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                          h.success ? "bg-success" : "bg-amber"
                        }`}
                      />
                      <span className="line-clamp-2 text-xs leading-relaxed text-ink/90">
                        {h.question}
                      </span>
                    </button>
                  ))}
                  {!history.length && (
                    <p className="px-2 py-3 text-xs text-muted">No queries yet.</p>
                  )}
                </div>
              )}
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {!open && (
        <button
          type="button"
          onClick={onToggle}
          className="absolute left-3 top-3 z-30 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface/90 text-muted shadow-sm backdrop-blur transition hover:text-ink"
          aria-label="Open sidebar"
        >
          <PanelLeftOpen size={16} />
        </button>
      )}
    </>
  );
}
