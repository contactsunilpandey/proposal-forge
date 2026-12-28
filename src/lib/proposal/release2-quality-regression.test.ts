import { describe, expect, it, vi } from "vitest";
import type { ProposalDraft, WorkflowState } from "@/lib/workflow/state";
import { exportDocumentNode } from "@/lib/workflow/nodes";
import { evaluateLegacyProposalQuality as evaluateProposalQuality, type QualityFindingResolution } from "./quality-gate";
import { advanceQualityRevalidationAttempts, applyDeterministicQualityResolutions } from "./quality-resolution";

vi.mock("./quality-repository", () => ({
  persistQualityReport: vi.fn(),
  persistRequirementCatalog: vi.fn(),
}));

const REGRESSION_PROPOSAL_ID = "a98e7321-c7ef-4496-83b1-afec7c423d21";

function quality(draft: ProposalDraft, resolutions: Record<string, QualityFindingResolution> = {}) {
  return evaluateProposalQuality({ requirements: [], proposal: draft, evidence: [], qualityFindingResolutions: resolutions, generatedAt: "2026-09-01T00:00:00.000Z" });
}

describe(`Release 2 end-to-end quality regression ${REGRESSION_PROPOSAL_ID}`, () => {
  it("persists exact-target decisions, detects unchanged revisions, and prevents final export", async () => {
    const draft: ProposalDraft = {
      summary: {
        title: "Executive Summary",
        content: "We will guarantee the legacy migration outcome.",
        evidence: [],
        blocks: [
          { type: "paragraph", text: "We will guarantee delivery.", requirementIds: [], evidenceIds: [] },
          { type: "paragraph", text: "We will guarantee delivery.", requirementIds: [], evidenceIds: [] },
          { type: "paragraph", text: "We will ensure compliance.", requirementIds: [], evidenceIds: [] },
        ],
      },
    };
    const initial = quality(draft);
    const blockers = initial.findings.filter((finding) => finding.code === "unsupported_claim");
    expect(blockers).toHaveLength(4);
    expect(new Set(blockers.map((finding) => finding.id)).size).toBe(4);
    expect(blockers.every((finding) => finding.blockLocation && finding.offendingExcerpt && finding.evidenceRejectionReason)).toBe(true);

    const byLocation = new Map(blockers.map((finding) => [finding.blockLocation, finding]));
    const resolutions: Record<string, QualityFindingResolution> = {
      [byLocation.get("summary.blocks[0]")!.id]: { action: "remove_claim", note: "Remove it", findingFingerprint: byLocation.get("summary.blocks[0]")!.fingerprint },
      [byLocation.get("summary.blocks[1]")!.id]: { action: "convert_to_assumption", note: "Qualify it", findingFingerprint: byLocation.get("summary.blocks[1]")!.fingerprint },
      [byLocation.get("summary.blocks[2]")!.id]: { action: "manager_authorize", note: "Approved by accountable manager", findingFingerprint: byLocation.get("summary.blocks[2]")!.fingerprint },
      [byLocation.get("summary.content")!.id]: { action: "revise", note: "We will guarantee the legacy migration outcome.", findingFingerprint: byLocation.get("summary.content")!.fingerprint },
    };
    expect(JSON.parse(JSON.stringify(resolutions))).toEqual(resolutions);

    const deterministicallyEdited = applyDeterministicQualityResolutions(draft, initial, resolutions);
    expect(deterministicallyEdited.summary.blocks).toHaveLength(2);
    expect(deterministicallyEdited.summary.blocks?.[0]).toMatchObject({ type: "paragraph", requirementIds: [], evidenceIds: [] });
    const regenerated = quality(deterministicallyEdited, resolutions);
    expect(regenerated.blocking).toBe(true);
    expect(regenerated.findings).toHaveLength(1);
    expect(regenerated.findings[0].previousResolutionAttempt).toContain("Revision attempted but finding remains");

    const blocked = await exportDocumentNode({
      proposalId: REGRESSION_PROPOSAL_ID,
      proposalDraft: deterministicallyEdited,
      finalProposal: deterministicallyEdited,
      normalizedRequirements: [],
      requirementSectionOverrides: {},
      qualityFindingResolutions: resolutions,
    } as unknown as WorkflowState);
    expect(blocked.qualityReport.blocking).toBe(true);
    expect(blocked.exportUrl).toBe("");
  });

  it("keeps manager authorization stable if checkpoint resume changes a block index", () => {
    const original: ProposalDraft = { scope: { title: "Scope", evidence: [], blocks: [{ type: "paragraph", text: "We will ensure compliance.", requirementIds: [], evidenceIds: [] }] } };
    const finding = quality(original).findings[0];
    const resolutions = { [finding.id]: { action: "manager_authorize" as const, note: "Approved after review", findingFingerprint: finding.fingerprint } };
    const resumed: ProposalDraft = { scope: { ...original.scope, blocks: [{ type: "paragraph", text: "Background context.", requirementIds: [], evidenceIds: [] }, ...original.scope.blocks!] } };
    expect(quality(resumed, resolutions).blocking).toBe(false);
  });

  it("does not recreate the captured semantic Scope blocker after an exact Manager Review replacement", () => {
    // Production history for this one semantic issue. Earlier application builds
    // changed the QF id whenever regenerated wording or its block index changed.
    const capturedFindingIds = ["QF-EADDFF8A", "QF-DEBEE22A", "QF-765C2645", "QF-235B449A", "QF-5327B2B8"];
    const supplierCommitment = "Phase 1 development will be designed to integrate with the existing enterprise systems and future-phase capabilities.";
    const correctedClientContext = "The RFP identifies the existing enterprise systems as integration context and lists additional capabilities as potential future-phase scope.";
    const draft: ProposalDraft = {
      scope: { title: "Scope", evidence: [], blocks: [{ type: "paragraph", text: supplierCommitment, requirementIds: [], evidenceIds: [] }] },
    };
    const initial = quality(draft);
    const finding = initial.findings.find((item) => item.code === "unsupported_claim")!;
    expect(finding).toBeDefined();

    // Recreate the observed Manager Review ancestry: wording/location-driven QF
    // ids changed, but every revalidation belongs to the same semantic issue.
    let historicalAttempts: Record<string, number> = {};
    for (const historicalId of capturedFindingIds.slice(0, 2)) {
      const historicalFinding = { ...finding, id: historicalId };
      historicalAttempts = advanceQualityRevalidationAttempts(historicalAttempts, [historicalFinding.semanticKey!], 2);
    }
    expect(() => advanceQualityRevalidationAttempts(
      historicalAttempts,
      [{ ...finding, id: capturedFindingIds[2] }.semanticKey!],
      2,
    )).toThrow(/could not converge after 2 correction cycles/i);

    const resolution: QualityFindingResolution = {
      action: "revise",
      note: correctedClientContext,
      findingFingerprint: finding.fingerprint,
      semanticKey: finding.semanticKey,
    };
    // Exact replacements are applied before revalidation and never converted
    // into an instruction for regenerateSectionsNode.
    const corrected = applyDeterministicQualityResolutions(draft, initial, { [finding.id]: resolution });
    expect(corrected.scope.blocks?.[0]).toMatchObject({ type: "paragraph", text: correctedClientContext });

    const revalidated = quality(corrected, { [finding.id]: resolution });
    expect(revalidated.blocking).toBe(false);
    expect(revalidated.findings.some((item) => item.semanticKey === finding.semanticKey)).toBe(false);
    expect(JSON.stringify(corrected)).not.toContain("will be designed to integrate");
    expect(new Set(capturedFindingIds).size).toBe(5);
  });
});
