import { useEffect, useRef, type FormEvent } from "react";
import { motion } from "framer-motion";
import { ArrowRight, Loader2, Sparkles } from "lucide-react";

interface Props {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  loading: boolean;
  docked: boolean;
}

export function CommandBar({ value, onChange, onSubmit, loading, docked }: Props) {
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!docked) inputRef.current?.focus();
  }, [docked]);

  const handleSubmit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!value.trim() || loading) return;
    onSubmit();
  };

  return (
    <motion.div
      layout
      transition={{ type: "spring", stiffness: 320, damping: 30 }}
      className={
        docked
          ? "sticky top-0 z-10 border-b border-border bg-canvas/85 backdrop-blur-md"
          : "relative mx-auto w-full max-w-2xl"
      }
    >
      {!docked && (
        <div className="command-glow pointer-events-none absolute inset-x-0 -top-24 h-48" />
      )}
      <form
        onSubmit={handleSubmit}
        className={docked ? "mx-auto flex max-w-5xl items-end gap-3 px-6 py-3" : "relative"}
      >
        {!docked && (
          <div className="mb-6 text-center">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-border bg-surface/80 px-3 py-1 text-xs text-muted">
              <Sparkles size={12} className="text-accent" />
              Ask your database in plain English
            </div>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">QueryMind</h1>
            <p className="mt-2 text-sm text-muted">
              Schema-aware SQL agent with self-correction and interactive charts.
            </p>
          </div>
        )}

        <div
          className={`flex w-full items-end gap-2 rounded-xl border border-border bg-surface shadow-glow ${
            docked ? "px-3 py-2" : "px-4 py-3"
          }`}
        >
          <textarea
            ref={inputRef}
            rows={docked ? 1 : 2}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder="Which products lost sales last month?"
            className="max-h-32 min-h-[28px] flex-1 resize-none bg-transparent text-sm outline-none placeholder:text-muted/70"
            disabled={loading}
          />
          <button
            type="submit"
            disabled={loading || !value.trim()}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-ink px-3 text-sm font-medium text-canvas transition disabled:opacity-40 dark:bg-white dark:text-black"
          >
            {loading ? <Loader2 size={14} className="animate-spin" /> : <ArrowRight size={14} />}
            {docked ? "Run" : "Analyze"}
          </button>
        </div>
      </form>
    </motion.div>
  );
}
