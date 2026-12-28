import type { MetricResult } from "./types";

export interface RetrievalObservation {
  caseId: string;
  relevantIds: string[];
  returnedIds: string[];
  forbiddenIds?: string[];
}

export function evaluateRetrieval(observations: RetrievalObservation[], precisionK = 6): MetricResult[] {
  if (!observations.length) return [
    { name: "retrieval_sample_available", value: false, status: "unproven", threshold: "at least one labeled case", sampleSize: 0 },
  ];
  let recall = 0;
  let reciprocalRank = 0;
  let precision = 0;
  let leakage = 0;
  for (const observation of observations) {
    const relevant = new Set(observation.relevantIds);
    const returned = observation.returnedIds;
    const hits = returned.filter(id => relevant.has(id));
    recall += relevant.size ? new Set(hits).size / relevant.size : 1;
    const first = returned.findIndex(id => relevant.has(id));
    reciprocalRank += first < 0 ? 0 : 1 / (first + 1);
    const precisionWindow = returned.slice(0, precisionK);
    precision += precisionWindow.length ? precisionWindow.filter(id => relevant.has(id)).length / precisionWindow.length : 0;
    if (returned.some(id => new Set(observation.forbiddenIds ?? []).has(id))) leakage += 1;
  }
  const count = observations.length;
  return [
    { name: "recall", value: recall / count, status: recall / count >= 0.9 ? "pass" : "fail", threshold: ">= 0.90", sampleSize: count },
    { name: "mrr", value: reciprocalRank / count, status: reciprocalRank / count >= 0.8 ? "pass" : "fail", threshold: ">= 0.80", sampleSize: count },
    { name: `precision_at_${precisionK}`, value: precision / count, status: precision / count >= 0.5 ? "pass" : "fail", threshold: ">= 0.50", sampleSize: count },
    { name: "scope_leakage_rate", value: leakage / count, status: leakage === 0 ? "pass" : "fail", threshold: "= 0", sampleSize: count },
  ];
}
