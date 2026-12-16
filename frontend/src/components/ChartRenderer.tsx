import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ChartConfig, ChartType } from "../types";

const COLORS = [
  "var(--qm-chart-1)",
  "var(--qm-chart-2)",
  "var(--qm-chart-3)",
  "var(--qm-chart-4)",
  "var(--qm-chart-5)",
];

interface Props {
  rows: Record<string, unknown>[];
  columns: string[];
  chart: ChartConfig;
  overrideType?: ChartType;
}

function toNumber(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
  return 0;
}

function tooltipStyle() {
  return {
    backgroundColor: "var(--qm-elevated)",
    border: "1px solid var(--qm-border)",
    borderRadius: 8,
    fontSize: 12,
    color: "var(--qm-ink)",
  };
}

export function ChartRenderer({ rows, columns, chart, overrideType }: Props) {
  const type = overrideType || chart.chart_type;
  const xKey = chart.x_key && columns.includes(chart.x_key) ? chart.x_key : columns[0];
  const yKeys =
    chart.y_keys?.filter((k) => columns.includes(k)).length
      ? chart.y_keys.filter((k) => columns.includes(k))
      : columns.slice(1).filter((c) => rows.some((r) => typeof r[c] === "number" || !Number.isNaN(Number(r[c]))));

  if (!rows.length || type === "table" || !xKey) {
    return (
      <div className="overflow-auto rounded-lg border border-border">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-elevated text-xs uppercase tracking-wide text-muted">
            <tr>
              {columns.map((c) => (
                <th key={c} className="px-3 py-2 font-mono font-medium">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 100).map((row, i) => (
              <tr key={i} className="border-t border-border">
                {columns.map((c) => (
                  <td key={c} className="px-3 py-2 font-mono text-xs tabular-nums">
                    {formatCell(row[c])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <div className="p-6 text-center text-sm text-muted">No rows returned.</div>}
      </div>
    );
  }

  const data = rows.map((r) => {
    const out: Record<string, unknown> = { [xKey]: r[xKey] };
    for (const y of yKeys) out[y] = toNumber(r[y]);
    return out;
  });

  if (type === "pie") {
    const y = yKeys[0];
    const pieData = rows.slice(0, 12).map((r) => ({
      name: String(r[xKey]),
      value: toNumber(r[y]),
    }));
    return (
      <div className="h-80 w-full">
        <ResponsiveContainer>
          <PieChart>
            <Pie data={pieData} dataKey="value" nameKey="name" outerRadius={110} label>
              {pieData.map((_, i) => (
                <Cell key={i} fill={COLORS[i % COLORS.length]} />
              ))}
            </Pie>
            <Tooltip contentStyle={tooltipStyle()} />
            <Legend />
          </PieChart>
        </ResponsiveContainer>
      </div>
    );
  }

  const ChartTag = type === "line" ? LineChart : type === "area" ? AreaChart : BarChart;

  return (
    <div className="h-80 w-full">
      <ResponsiveContainer>
        <ChartTag data={data} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
          <CartesianGrid stroke="var(--qm-border)" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey={xKey}
            tick={{ fill: "var(--qm-muted)", fontSize: 11 }}
            axisLine={{ stroke: "var(--qm-border)" }}
            tickLine={false}
          />
          <YAxis
            tick={{ fill: "var(--qm-muted)", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            width={56}
          />
          <Tooltip contentStyle={tooltipStyle()} />
          <Legend />
          {yKeys.map((y, i) => {
            const color = COLORS[i % COLORS.length];
            if (type === "line") {
              return (
                <Line
                  key={y}
                  type="monotone"
                  dataKey={y}
                  stroke={color}
                  strokeWidth={2}
                  dot={false}
                />
              );
            }
            if (type === "area") {
              return (
                <Area
                  key={y}
                  type="monotone"
                  dataKey={y}
                  stroke={color}
                  fill={color}
                  fillOpacity={0.2}
                />
              );
            }
            return <Bar key={y} dataKey={y} fill={color} radius={[4, 4, 0, 0]} />;
          })}
        </ChartTag>
      </ResponsiveContainer>
    </div>
  );
}

function formatCell(v: unknown): string {
  if (v == null) return "—";
  if (typeof v === "number") return v.toLocaleString();
  return String(v);
}
