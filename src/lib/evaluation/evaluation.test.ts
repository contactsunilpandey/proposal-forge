import { describe, expect, it } from "vitest";
import { evaluateRag } from "./rag";

describe("component and RAG evaluation", () => {
  it("fails closed when independent explanation evidence is absent", () => {
    const report = evaluateRag({
      sourceSetId: "synthetic-a",
      retrieval: [{ caseId: "r1", relevantIds: ["a"], returnedIds: ["a", "b"] }],
      generation: {
        mandatoryRequirements: 2,
        resolvedMandatoryRequirements: 2,
        evidenceReferences: 2,
        validEvidenceReferences: 2,
        unsupportedMaterialClaims: 0,
        commercialReconciliationErrors: 0,
        blockingContradictions: 0,
        structuredOutputValid: true,
      },
      operations: [{ status: "succeeded", durationMs: 100, retryCount: 0, usageRecorded: true }],
      maximumOperationP95Ms: 500,
    });
    expect(report.status).toBe("unproven");
    expect(report.metrics.find(metric => metric.name === "explanation_accuracy")?.status).toBe("unproven");
  });

  it("reports source leakage as a failure", () => {
    const report = evaluateRag({
      sourceSetId: "synthetic-a",
      retrieval: [{ caseId: "r1", relevantIds: ["a"], returnedIds: ["a", "other-owner"], forbiddenIds: ["other-owner"] }],
      generation: {
        mandatoryRequirements: 1, resolvedMandatoryRequirements: 1,
        evidenceReferences: 1, validEvidenceReferences: 1,
        unsupportedMaterialClaims: 0, commercialReconciliationErrors: 0,
        blockingContradictions: 0, structuredOutputValid: true,
        humanReviewedExplanations: 20, humanCorrectExplanations: 20,
      },
      operations: [{ status: "succeeded", durationMs: 100, retryCount: 0, usageRecorded: true }],
      maximumOperationP95Ms: 500,
    });
    expect(report.status).toBe("fail");
    expect(report.metrics.find(metric => metric.name === "scope_leakage_rate")?.value).toBe(1);
  });
});
