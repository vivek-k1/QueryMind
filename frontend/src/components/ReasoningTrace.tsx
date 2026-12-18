import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, ChevronDown, Loader2, AlertTriangle, Circle } from "lucide-react";
import type { AgentStep } from "../types";

interface Props {
  steps: AgentStep[];
  loading: boolean;
}

export function ReasoningTrace({ steps, loading }: Props) {
  const [open, setOpen] = useState(true);
  if (!steps.length && !loading) return null;

  const latest = steps[steps.length - 1];

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface/80 backdrop-blur-sm">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-medium tracking-tight">
            Reasoning
            {loading && <Loader2 size={13} className="animate-spin text-accent" />}
            {!loading && steps.length > 0 && (
              <span className="rounded-md border border-border px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted">
                {steps.length} steps
              </span>
            )}
          </div>
          {!open && latest && (
            <p className="mt-0.5 truncate text-xs text-muted">{latest.message}</p>
          )}
        </div>
        <ChevronDown
          size={15}
          className={`shrink-0 text-muted transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22 }}
            className="overflow-hidden"
          >
            <div className="border-t border-border px-4 py-3">
              <ol className="space-y-0">
                {steps.map((s, i) => {
                  const isRetry = s.status === "retry";
                  const isError = s.status === "error";
                  const isRunning = s.status === "running";
                  const isLast = i === steps.length - 1;
                  return (
                    <motion.li
                      key={`${s.step}-${i}-${s.message}`}
                      initial={{ opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.2 }}
                      className="relative flex gap-3 pb-3 last:pb-0"
                    >
                      {!isLast && (
                        <span className="absolute left-[7px] top-4 h-[calc(100%-8px)] w-px bg-border" />
                      )}
                      <span
                        className={`relative z-[1] mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                          isRetry
                            ? "text-amber"
                            : isError
                              ? "text-red-400"
                              : isRunning
                                ? "text-accent"
                                : "text-success"
                        }`}
                      >
                        {isRunning ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : isRetry || isError ? (
                          <AlertTriangle size={14} />
                        ) : s.status === "done" ? (
                          <CheckCircle2 size={14} />
                        ) : (
                          <Circle size={12} className="text-muted" />
                        )}
                      </span>
                      <div className="min-w-0 pt-px">
                        <p
                          className={`text-xs leading-snug ${
                            isRetry
                              ? "font-medium text-amber"
                              : isError
                                ? "font-medium text-red-400"
                                : isRunning
                                  ? "font-medium text-ink"
                                  : "text-muted"
                          }`}
                        >
                          {s.message}
                        </p>
                      </div>
                    </motion.li>
                  );
                })}
                {!steps.length && loading && (
                  <li className="flex items-center gap-2 text-xs text-muted">
                    <Loader2 size={13} className="animate-spin text-accent" />
                    Starting agent…
                  </li>
                )}
              </ol>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
