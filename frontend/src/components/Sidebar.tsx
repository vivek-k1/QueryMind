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
  const short = type.replace("character varying", "varchar").replace("timestamp with time zone", "timestamptz");
  return (
    <span className="rounded px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-muted bg-canvas/60 border border-border">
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

  return (
    <>
      <AnimatePresence initial={false}>
        {open && (
          <motion.aside
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 300, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="relative z-20 flex h-full shrink-0 flex-col overflow-hidden border-r border-border bg-surface"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-border">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-md bg-accent/15 text-accent">
                  <Sparkles size={14} />
                </div>
                <div>
                  <div className="text-sm font-semibold tracking-tight">QueryMind</div>
                  <div className="text-[11px] text-muted">NL → SQL analytics</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <ThemeToggle dark={dark} onToggle={onThemeToggle} />
                <button
                  type="button"
                  onClick={onToggle}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border text-muted hover:text-ink"
                >
                  <PanelLeftClose size={15} />
                </button>
              </div>
            </div>

            <div className="flex gap-1 border-b border-border p-2">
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
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs transition ${
                    section === key
                      ? "bg-elevated text-ink border border-border"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  <Icon size={13} />
                  {label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-3">
              {section === "schema" && (
                <div className="space-y-1">
                  {sortedTables.map((t) => {
                    const isOpen = !!expanded[t.table_name];
                    return (
                      <div key={t.table_name} className="rounded-md border border-transparent hover:border-border">
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 px-2 py-1.5 text-left"
                          onClick={() =>
                            setExpanded((s) => ({ ...s, [t.table_name]: !s[t.table_name] }))
                          }
                        >
                          {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          <Table2 size={14} className="text-accent" />
                          <span className="flex-1 truncate font-mono text-xs">{t.table_name}</span>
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
                              className="overflow-hidden px-2 pb-2"
                            >
                              <div className="ml-5 space-y-1 border-l border-border pl-2">
                                {t.columns.map((c) => (
                                  <div
                                    key={c.column_name}
                                    className="flex items-center justify-between gap-2 py-0.5"
                                  >
                                    <span className="truncate font-mono text-[11px]">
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
                    <p className="px-2 text-xs text-muted">Schema unavailable. Start Postgres and seed data.</p>
                  )}
                </div>
              )}

              {section === "prompts" && (
                <div className="space-y-2">
                  {samples.map((s) => (
                    <button
                      key={s.title}
                      type="button"
                      onClick={() => onSelectQuestion(s.question)}
                      className="w-full rounded-lg border border-border bg-elevated/50 px-3 py-2.5 text-left transition hover:bg-elevated"
                    >
                      <div className="text-[10px] uppercase tracking-wider text-muted">{s.category}</div>
                      <div className="mt-0.5 text-sm font-medium">{s.title}</div>
                      <div className="mt-1 text-xs text-muted line-clamp-2">{s.question}</div>
                    </button>
                  ))}
                </div>
              )}

              {section === "history" && (
                <div className="space-y-2">
                  {history.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => onSelectQuestion(h.question)}
                      className="w-full rounded-lg border border-border px-3 py-2 text-left hover:bg-elevated"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${h.success ? "bg-success" : "bg-amber"}`}
                        />
                        <span className="truncate text-xs">{h.question}</span>
                      </div>
                    </button>
                  ))}
                  {!history.length && (
                    <p className="px-2 text-xs text-muted">No queries yet.</p>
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
          className="absolute left-3 top-3 z-30 inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-surface text-muted shadow-sm hover:text-ink"
        >
          <PanelLeftOpen size={16} />
        </button>
      )}
    </>
  );
}
