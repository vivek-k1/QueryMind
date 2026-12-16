export type ChartType = "bar" | "line" | "area" | "pie" | "table";

export interface ChartConfig {
  chart_type: ChartType;
  x_key?: string | null;
  y_keys: string[];
  title: string;
  unit?: string | null;
}

export interface AttemptLog {
  attempt_number: number;
  sql: string;
  error?: string | null;
  status: "success" | "error" | "empty";
  latency_ms: number;
  row_count: number;
}

export interface AgentStep {
  step: string;
  status: "running" | "done" | "error" | "retry";
  message: string;
  detail?: Record<string, unknown> | null;
}

export interface QueryResult {
  question: string;
  explanation: string;
  sql: string;
  initial_sql?: string | null;
  corrected: boolean;
  chart: ChartConfig;
  columns: string[];
  rows: Record<string, unknown>[];
  attempts: AttemptLog[];
  steps: AgentStep[];
  latency_ms: number;
  success: boolean;
  error?: string | null;
}

export interface SchemaColumn {
  column_name: string;
  data_type: string;
  is_nullable?: string;
  udt_name?: string;
}

export interface SchemaTable {
  table_name: string;
  row_count: number;
  columns: SchemaColumn[];
}

export interface SamplePrompt {
  title: string;
  question: string;
  category: string;
}

export interface HistoryItem {
  id: string;
  question: string;
  success: boolean;
  chart_type?: string | null;
  created_at: string;
  explanation?: string | null;
}

export interface EvalSummary {
  baseline_accuracy: number;
  corrected_accuracy: number;
  lift_pp: number;
  avg_retries: number;
  avg_latency_ms_baseline: number;
  avg_latency_ms_corrected: number;
  error_breakdown: Record<string, number>;
  total_questions: number;
}

export interface EvalQuestionResult {
  id: string;
  question: string;
  baseline_pass: boolean;
  corrected_pass: boolean;
  retries_used: number;
  error_type?: string | null;
  latency_ms_baseline: number;
  latency_ms_corrected: number;
  baseline_sql?: string;
  corrected_sql?: string;
  baseline_error?: string | null;
  corrected_error?: string | null;
}

export interface EvalResults {
  available?: boolean;
  message?: string;
  summary?: EvalSummary | null;
  questions?: EvalQuestionResult[];
  generated_at?: string;
}
