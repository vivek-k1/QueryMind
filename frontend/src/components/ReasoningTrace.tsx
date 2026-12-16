import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, ChevronDown, Circle, Loader2, AlertTriangle } from "lucide-react";
import type { AgentStep } from "../types";

interface Props {
  steps: AgentStep[];
  loading: boolean;
}

export function ReasoningTrace({ steps, loading }: Props) {
  const [open, setOpen] = useState(true);
  if (!steps.length && !loading) return null;

  return (
    <div className="rounded-xl border border-border bg-surface">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-3 text-left"
      >
        <div className="flex items-center gap-2 text-sm font-medium">
          Live reasoning
          {loading && <Loader2 size={14} className="animate-spin text-accent" />}
        </div>
        <ChevronDown size={16} className={`text-muted transition ${open ? "rotate-180" : ""}`} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="flex flex-wrap gap-2 border-t border-border px-4 py-3">
              {steps.map((s, i) => {
                const isRetry = s.status === "retry";
                const isError = s.status === "error";
                const isRunning = s.status === "running";
                return (
                  <motion.div
                    key={`${s.step}-${i}-${s.message}`}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${
                      isRetry
                        ? "border-amber/40 bg-amber/10 text-amber"
                        : isError
                          ? "border-red-500/40 bg-red-500/10 text-red-400"
                          : isRunning
                            ? "border-accent/40 bg-accent/10 text-accent"
                            : "border-border bg-elevated text-muted"
                    }`}
                  >
                    {isRunning ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : isRetry || isError ? (
                      <AlertTriangle size={12} />
                    ) : s.status === "done" ? (
                      <CheckCircle2 size={12} className="text-success" />
                    ) : (
                      <Circle size={12} />
                    )}
                    <span>{s.message}</span>
                  </motion.div>
                );
              })}
              {!steps.length && loading && (
                <span className="text-xs text-muted">Starting agent…</span>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
