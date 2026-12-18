import { useEffect, useRef, type FormEvent } from "react";
import { motion } from "framer-motion";
import { ArrowRight, Loader2 } from "lucide-react";
import type { SamplePrompt } from "../types";

interface Props {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onPickSample?: (q: string) => void;
  samples?: SamplePrompt[];
  loading: boolean;
  docked: boolean;
}

export function CommandBar({
  value,
  onChange,
  onSubmit,
  onPickSample,
  samples = [],
  loading,
  docked,
}: Props) {
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!docked) inputRef.current?.focus();
  }, [docked]);

  const handleSubmit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!value.trim() || loading) return;
    onSubmit();
  };

  if (docked) {
    return (
      <motion.div
        layout
        transition={{ type: "spring", stiffness: 380, damping: 34 }}
        className="sticky top-0 z-10 border-b border-border bg-canvas/80 backdrop-blur-xl"
      >
        <form
          onSubmit={handleSubmit}
          className="mx-auto flex max-w-5xl items-end gap-3 px-4 py-3 sm:px-6"
        >
          <div className="qm-input-shell flex w-full items-end gap-2 rounded-xl border border-border bg-surface px-3 py-2">
            <textarea
              ref={inputRef}
              rows={1}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder="Ask another question…"
              className="max-h-28 min-h-[28px] flex-1 resize-none bg-transparent text-sm leading-6 outline-none placeholder:text-muted/60"
              disabled={loading}
              aria-label="Query"
            />
            <button
              type="submit"
              disabled={loading || !value.trim()}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-ink px-3 text-xs font-medium text-canvas transition hover:opacity-90 disabled:opacity-35 dark:bg-white dark:text-black"
            >
              {loading ? <Loader2 size={13} className="animate-spin" /> : <ArrowRight size={13} />}
              Run
            </button>
          </div>
        </form>
      </motion.div>
    );
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="relative mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-4 py-10 sm:px-6"
    >
      <div className="command-glow pointer-events-none absolute inset-x-0 top-8 h-64" />

      <div className="relative text-center">
        <motion.p
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05, duration: 0.4 }}
          className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted"
        >
          Natural language analytics
        </motion.p>
        <motion.h1
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1, duration: 0.45 }}
          className="mt-3 text-[2.5rem] font-semibold tracking-[-0.04em] sm:text-5xl"
        >
          QueryMind
        </motion.h1>
        <motion.p
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.16, duration: 0.45 }}
          className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted"
        >
          Ask in plain English. Schema-aware SQL with self-correction and charts.
        </motion.p>
      </div>

      <motion.form
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.22, duration: 0.45 }}
        onSubmit={handleSubmit}
        className="relative mt-8"
      >
        <div className="qm-input-shell rounded-2xl border border-border bg-surface/90 p-2 shadow-glow backdrop-blur-sm">
          <textarea
            ref={inputRef}
            rows={2}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder="Which products lost sales last month?"
            className="w-full resize-none bg-transparent px-3 py-2.5 text-[15px] leading-relaxed outline-none placeholder:text-muted/55"
            disabled={loading}
            aria-label="Natural language query"
          />
          <div className="flex items-center justify-between gap-3 px-2 pb-1 pt-1">
            <div className="hidden items-center gap-1.5 text-[11px] text-muted sm:flex">
              <span className="qm-kbd">Enter</span>
              <span>to run</span>
              <span className="mx-1 text-border">·</span>
              <span className="qm-kbd">Shift</span>
              <span>+</span>
              <span className="qm-kbd">Enter</span>
              <span>newline</span>
            </div>
            <button
              type="submit"
              disabled={loading || !value.trim()}
              className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-xl bg-ink px-4 text-sm font-medium text-canvas transition hover:opacity-90 disabled:opacity-35 dark:bg-white dark:text-black"
            >
              {loading ? <Loader2 size={14} className="animate-spin" /> : <ArrowRight size={14} />}
              Analyze
            </button>
          </div>
        </div>
      </motion.form>

      {samples.length > 0 && onPickSample && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.35, duration: 0.5 }}
          className="relative mt-8"
        >
          <p className="mb-3 text-center text-[11px] uppercase tracking-[0.14em] text-muted/80">
            Try asking
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {samples.slice(0, 4).map((s) => (
              <button
                key={s.title}
                type="button"
                onClick={() => onPickSample(s.question)}
                className="max-w-full truncate rounded-full border border-border/80 bg-transparent px-3.5 py-1.5 text-left text-xs text-muted transition hover:border-border hover:bg-surface hover:text-ink"
              >
                {s.question}
              </button>
            ))}
          </div>
        </motion.div>
      )}
    </motion.div>
  );
}
