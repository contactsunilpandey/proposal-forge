export type EvaluationStatus = "pass" | "fail" | "unproven";

export interface MetricResult {
  name: string;
  value: number | boolean;
  status: EvaluationStatus;
  threshold: string;
  sampleSize: number;
}

export interface EvaluationReport {
  schemaVersion: "rag-evaluation-v1";
  runId: string;
  createdAt: string;
  sourceSetId: string;
  embeddingProfileId?: string;
  rerankerId?: string;
  metrics: MetricResult[];
  status: EvaluationStatus;
}

export function aggregateStatus(metrics: MetricResult[]): EvaluationStatus {
  if (metrics.some(metric => metric.status === "fail")) return "fail";
  if (metrics.some(metric => metric.status === "unproven")) return "unproven";
  return "pass";
}
