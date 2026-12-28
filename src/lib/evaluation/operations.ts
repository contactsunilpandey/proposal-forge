import type { MetricResult } from "./types";

export interface OperationObservation {
  status: "succeeded" | "failed" | "terminated";
  durationMs: number;
  retryCount: number;
  usageRecorded: boolean;
}

function percentile(values: number[], fraction: number): number {
  if (!values.length) return 0;
  const ordered = [...values].sort((left, right) => left - right);
  return ordered[Math.ceil(fraction * ordered.length) - 1];
}

export function evaluateOperations(observations: OperationObservation[], maximumP95Ms: number): MetricResult[] {
  if (!observations.length) return [
    { name: "operations_sample_available", value: false, status: "unproven", threshold: "at least one completed operation", sampleSize: 0 },
  ];
  const count = observations.length;
  const successRate = observations.filter(item => item.status === "succeeded").length / count;
  const p95 = percentile(observations.map(item => item.durationMs), 0.95);
  const usageCompleteness = observations.filter(item => item.usageRecorded).length / count;
  const retryRate = observations.filter(item => item.retryCount > 0).length / count;
  return [
    { name: "operation_success_rate", value: successRate, status: successRate >= 0.99 ? "pass" : "fail", threshold: ">= 0.99", sampleSize: count },
    { name: "operation_latency_p95_ms", value: p95, status: p95 <= maximumP95Ms ? "pass" : "fail", threshold: `<= ${maximumP95Ms}`, sampleSize: count },
    { name: "usage_recording_completeness", value: usageCompleteness, status: usageCompleteness === 1 ? "pass" : "fail", threshold: "= 1.00", sampleSize: count },
    { name: "operation_retry_rate", value: retryRate, status: "pass", threshold: "reported; release threshold set by deployment SLO", sampleSize: count },
  ];
}
