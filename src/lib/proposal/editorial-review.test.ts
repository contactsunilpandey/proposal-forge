import { describe, expect, it } from "vitest";
import type { ProposalDraft } from "@/lib/workflow/state";
import { advanceEditorialCycle, canRunEditorialCorrection, evaluateEditorialQuality } from "./editorial-review";
import { release3EditorialBenchmarks } from "./fixtures/release3-editorial-benchmarks";

function paragraph(text: string) {
  return { type: "paragraph" as const, text, evidenceIds: [], requirementIds: [] };
}

describe("Release 3 editorial review", () => {
  it("returns located generic-language and semantic-format findings", () => {
    const draft: ProposalDraft = {
      summary: { title: "Summary", blocks: [paragraph("Our world-class approach will drive business value with a contingency percentage of 0.15.")], evidence: [] },
    };
    const report = evaluateEditorialQuality(draft);
    expect(report.findings.map((item) => item.code)).toEqual(expect.arrayContaining(["generic_language", "semantic_format"]));
    expect(report.findings[0].blockLocations).toEqual(["summary.blocks[0]"]);
    expect(report.scorecard.total).toBeLessThan(100);
  });

  it("blocks conflicting delivery durations across sections", () => {
    const draft: ProposalDraft = {
      executiveSummary: { title: "Summary", blocks: [paragraph("Delivery is planned over 26 weeks following authorization and mobilization.")], evidence: [] },
      deliveryPlan: { title: "Delivery", blocks: [paragraph("The implementation duration is 32 weeks following authorization and mobilization.")], evidence: [] },
    };
    const report = evaluateEditorialQuality(draft);
    expect(report.blocking).toBe(true);
    expect(report.findings).toContainEqual(expect.objectContaining({ code: "cross_section_conflict", severity: "blocking" }));
  });

  it("detects repeated cross-section narrative", () => {
    const repeated = "The proposed integration service exchanges validated operational records with the client system through governed interfaces and monitored processing.";
    const report = evaluateEditorialQuality({
      scope: { title: "Scope", blocks: [paragraph(repeated)], evidence: [] },
      solution: { title: "Solution", blocks: [paragraph(repeated)], evidence: [] },
    });
    expect(report.findings).toContainEqual(expect.objectContaining({ code: "repetition" }));
  });

  it("blocks editor instructions and raw structured output in proposal text", () => {
    const report = evaluateEditorialQuality({
      summary: { title: "Executive Summary", blocks: [paragraph("Keep the client requirement and rewrite this section concisely.")], evidence: [] },
      risks: { title: "Risks", blocks: [paragraph('{"type":"risks","items":[]}')], evidence: [] },
    });
    expect(report.blocking).toBe(true);
    expect(report.findings.map((finding) => finding.code)).toEqual(expect.arrayContaining(["editor_instruction", "structured_output"]));
  });

  it("does not flag normal scope-to-module traceability as harmful repetition", () => {
    const report = evaluateEditorialQuality({
      scope: { title: "Scope of Work", blocks: [paragraph("The scope covers case intake workflow audit history governed interfaces access controls operational reporting and integration monitoring for the client teams.")], evidence: [] },
      modules: { title: "Functional Modules", blocks: [paragraph("Functional modules organize case intake workflow audit history governed interfaces access controls operational reporting and integration monitoring by user capability.")], evidence: [] },
    });
    expect(report.findings.some((finding) => finding.code === "repetition")).toBe(false);
  });

  it("flags solution narrative placed in the assumptions register", () => {
    const report = evaluateEditorialQuality({
      assumptions: { title: "Assumptions, Dependencies and Exclusions", blocks: [paragraph("The implementation approach includes solution architecture, integration description, milestone schedule, and functional modules.")], evidence: [] },
    });
    expect(report.findings).toContainEqual(expect.objectContaining({ code: "section_ownership" }));
  });

  it("enforces a bounded correction cycle", () => {
    const first = advanceEditorialCycle(undefined, 2);
    const second = advanceEditorialCycle(first);
    expect(first).toEqual({ completed: 1, maximum: 2, limitReached: false });
    expect(second).toEqual({ completed: 2, maximum: 2, limitReached: true });
    expect(canRunEditorialCorrection(second)).toBe(false);
  });

  it.each(release3EditorialBenchmarks)("matches the human rubric for $id", (scenario) => {
    const report = evaluateEditorialQuality(scenario.proposal);
    expect(report.blocking).toBe(scenario.humanRubric.expectedBlocking);
    expect(report.scorecard.total).toBeGreaterThanOrEqual(scenario.humanRubric.minimumScore);
    expect(report.findings.map((finding) => finding.code)).toEqual(expect.arrayContaining(scenario.humanRubric.expectedFindingCodes));
  });
});
