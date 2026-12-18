import { useMemo, useState, type ReactNode } from "react";
import * as Diff from "diff";
import { Check, Copy } from "lucide-react";

interface Props {
  sql: string;
  initialSql?: string | null;
  corrected: boolean;
}

export function SqlInspector({ sql, initialSql, corrected }: Props) {
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState<"sql" | "diff">(corrected && initialSql ? "diff" : "sql");

  const diffParts = useMemo(() => {
    if (!initialSql || !corrected) return [];
    return Diff.diffLines(initialSql.trim(), sql.trim());
  }, [initialSql, sql, corrected]);

  const copy = async () => {
    await navigator.clipboard.writeText(sql);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-canvas/40">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <div className="inline-flex rounded-lg border border-border bg-surface/50 p-0.5">
          <TabButton active={tab === "sql"} onClick={() => setTab("sql")}>
            SQL
          </TabButton>
          {corrected && initialSql && (
            <TabButton active={tab === "diff"} onClick={() => setTab("diff")}>
              Diff
            </TabButton>
          )}
        </div>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted transition hover:bg-elevated hover:text-ink"
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <div className="overflow-auto p-4">
        {tab === "sql" ? (
          <pre className="whitespace-pre-wrap font-mono text-[12px] leading-6 text-ink/90">
            {highlightSql(sql)}
          </pre>
        ) : (
          <pre className="whitespace-pre-wrap font-mono text-[12px] leading-6">
            {diffParts.map((part, i) => (
              <span
                key={i}
                className={
                  part.added
                    ? "bg-emerald-500/15 text-emerald-300"
                    : part.removed
                      ? "bg-red-500/15 text-red-300 line-through"
                      : "text-muted"
                }
              >
                {part.value}
              </span>
            ))}
          </pre>
        )}
      </div>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-md px-2.5 py-1 text-xs transition ${
        active ? "bg-elevated text-ink shadow-sm" : "text-muted hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

const KEYWORDS =
  /\b(SELECT|FROM|WHERE|JOIN|LEFT|RIGHT|INNER|OUTER|ON|GROUP|BY|ORDER|LIMIT|ASC|DESC|AND|OR|AS|WITH|CASE|WHEN|THEN|ELSE|END|DISTINCT|HAVING|UNION|ALL|IN|NOT|NULL|IS|BETWEEN|LIKE|ILIKE|CAST|COALESCE|SUM|AVG|COUNT|MIN|MAX|DATE_TRUNC|INTERVAL|OVER|PARTITION|ROW_NUMBER|RANK)\b/gi;

function highlightSql(sql: string): ReactNode {
  const parts: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  const re = new RegExp(KEYWORDS);
  while ((m = re.exec(sql))) {
    if (m.index > last) parts.push(sql.slice(last, m.index));
    parts.push(
      <span key={m.index} className="text-accent">
        {m[0]}
      </span>
    );
    last = m.index + m[0].length;
  }
  parts.push(sql.slice(last));
  return parts;
}
