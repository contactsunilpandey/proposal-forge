import type { MetricResult } from "./types";

export interface GenerationObservation {
  mandatoryRequirements: number;
  resolvedMandatoryRequirements: number;
  evidenceReferences: number;
  validEvidenceReferences: number;
  unsupportedMaterialClaims: number;
  commercialReconciliationErrors: number;
  blockingContradictions: number;
  structuredOutputValid: boolean;
  humanReviewedExplanations?: number;
  humanCorrectExplanations?: number;
}

export function evaluateGeneration(value: GenerationObservation): MetricResult[] {
  const coverage = value.mandatoryRequirements ? value.resolvedMandatoryRequirements / value.mandatoryRequirements : 0;
  const citationValidity = value.evidenceReferences ? value.validEvidenceReferences / value.evidenceReferences : 0;
  const explanationAvailable = (value.humanReviewedExplanations ?? 0) > 0;
  const explanationAccuracy = explanationAvailable
    ? (value.humanCorrectExplanations ?? 0) / (value.humanReviewedExplanations ?? 1)
    : 0;
  return [
    { name: "mandatory_requirement_coverage", value: coverage, status: coverage === 1 ? "pass" : "fail", threshold: "= 1.00", sampleSize: value.mandatoryRequirements },
    { name: "evidence_reference_validity", value: citationValidity, status: citationValidity === 1 ? "pass" : "fail", threshold: "= 1.00", sampleSize: value.evidenceReferences },
    { name: "unsupported_material_claims", value: value.unsupportedMaterialClaims, status: value.unsupportedMaterialClaims === 0 ? "pass" : "fail", threshold: "= 0", sampleSize: 1 },
    { name: "commercial_reconciliation_errors", value: value.commercialReconciliationErrors, status: value.commercialReconciliationErrors === 0 ? "pass" : "fail", threshold: "= 0", sampleSize: 1 },
    { name: "blocking_contradictions", value: value.blockingContradictions, status: value.blockingContradictions === 0 ? "pass" : "fail", threshold: "= 0", sampleSize: 1 },
    { name: "structured_output_valid", value: value.structuredOutputValid, status: value.structuredOutputValid ? "pass" : "fail", threshold: "true", sampleSize: 1 },
    { name: "explanation_accuracy", value: explanationAccuracy, status: explanationAvailable ? (explanationAccuracy >= 0.95 ? "pass" : "fail") : "unproven", threshold: ">= 0.95 independently reviewed", sampleSize: value.humanReviewedExplanations ?? 0 },
  ];
}
