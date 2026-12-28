import { describe, expect, it } from "vitest";
import type { ProposalQualityReport } from "./quality-gate";
import { advanceQualityRevalidationAttempts, applyDeterministicQualityResolutions, buildConsolidatedQualityFeedback, resolveAllEligible } from "./quality-resolution";
import type { ProposalDraft } from "@/lib/workflow/state";

const report: ProposalQualityReport = {
  generatedAt: "2026-09-01T00:00:00.000Z",
  blocking: true,
  summary: { blocking: 2, warning: 1, suggestion: 0, requirements: 0, addressed: 0, excluded: 0 },
  coverage: [],
  findings: [
    { id: "QF-1", severity: "blocking", code: "unsupported_claim", message: "Unsupported commitment", requirementIds: [], evidenceIds: [], sectionKeys: ["summary"] },
    { id: "QF-2", severity: "blocking", code: "contradiction", message: "Contradictory response", requirementIds: [], evidenceIds: [], sectionKeys: ["summary", "scope"] },
    { id: "QF-3", severity: "warning", code: "ambiguity", message: "Ambiguous wording", requirementIds: [], evidenceIds: [], sectionKeys: ["scope"] },
  ],
};

describe("consolidated quality resolutions", () => {
  it("combines all affected finding instructions per section in one pass", () => {
    const feedback = buildConsolidatedQualityFeedback(report, {
      "QF-1": { action: "remove_claim", note: "Delete the promise" },
      "QF-2": { action: "revise", note: "Use the confirmed scope" },
      "QF-3": { action: "acknowledge_warning", note: "Reviewed" },
    });
    expect(feedback.summary).toContain("Remove the unsupported claim");
    expect(feedback.summary).toContain("Revise to resolve");
    expect(feedback.scope).toContain("Revise to resolve");
  });

  it("acknowledges warnings in bulk without resolving blockers", () => {
    expect(resolveAllEligible(report)).toEqual({
      "QF-3": { action: "acknowledge_warning", note: "Reviewed in consolidated manager review." },
    });
  });

  it("uses plain checkpoint-safe records", () => {
    const resolutions = { "QF-1": { action: "manager_authorize" as const, note: "Approved by accountable manager" } };
    expect(JSON.parse(JSON.stringify(resolutions))).toEqual(resolutions);
  });

  it("bounds correction cycles per stable underlying finding", () => {
    const first = advanceQualityRevalidationAttempts(undefined, ["QF-STABLE"], 2);
    const second = advanceQualityRevalidationAttempts(first, ["QF-STABLE"], 2);
    expect(second["QF-STABLE"]).toBe(2);
    expect(() => advanceQualityRevalidationAttempts(second, ["QF-STABLE"], 2)).toThrow(/could not converge.*manual review/i);
  });

  it("converts requirement claims without removing IDs, evidence, or coverage structure", () => {
    const draft: ProposalDraft = {
      understanding: {
        title: "Understanding",
        evidence: [],
        blocks: [{ type: "requirements", items: [{ id: "REQ-1", requirement: "Availability", response: "The platform will achieve 99.9% availability.", status: "proposed", evidenceIds: ["EV-1"] }] }],
      },
    };
    const finding = { ...report.findings[0], id: "QF-REQ", blockLocation: "understanding.blocks[0]", offendingExcerpt: "The platform will achieve 99.9% availability." };
    const edited = applyDeterministicQualityResolutions(draft, { ...report, findings: [finding] }, { "QF-REQ": { action: "convert_to_assumption", note: "Qualify" } });
    expect(edited.understanding.blocks?.[0]).toEqual({
      type: "requirements",
      items: [{ id: "REQ-1", requirement: "Availability", response: "Explicit assumption: The platform will achieve 99.9% availability.", status: "assumption", evidenceIds: ["EV-1"] }],
    });
  });

  it("qualifies supplier commitments without producing broken replacement grammar", () => {
    const draft: ProposalDraft = {
      delivery: {
        title: "Delivery",
        evidence: [],
        blocks: [{ type: "paragraph", text: "We will ensure integration support.", evidenceIds: [], requirementIds: [] }],
      },
    };
    const finding = { ...report.findings[0], id: "QF-GRAMMAR", blockLocation: "delivery.blocks[0]", offendingExcerpt: "We will ensure integration support." };
    const edited = applyDeterministicQualityResolutions(draft, { ...report, findings: [finding] }, { "QF-GRAMMAR": { action: "convert_to_assumption", note: "Qualify" } });
    expect(edited.delivery.blocks?.[0]).toMatchObject({
      text: "Explicit assumption: The proposed solution is expected to provide integration support.",
    });
    expect(JSON.stringify(edited)).not.toContain("to is expected to");
  });
});
