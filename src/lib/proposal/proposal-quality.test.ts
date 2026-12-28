import { describe, expect, it } from "vitest";
import type { ProposalDraft } from "@/lib/workflow/state";
import { collectProposalEvidence, finalizeProposalDraft, reconcileRequirementStatuses } from "./proposal-quality";

const clientEvidence = {
  sourceId: "E1", version: 1, documentId: null, fileName: "rfp.docx", documentType: "client_rfp", sectionTitle: "Requirements",
  chunkIndex: 1, pageNumber: null, paragraphIndex: null, worksheetName: null, tableId: null,
  cellRange: null, rowIndex: null, requirementIds: ["REQ-1"], excerpt: "Requirement",
};

describe("proposal-level quality controls", () => {
  it("downgrades unsupported confirmed capability claims and applies one status everywhere", () => {
    const draft: ProposalDraft = {
      understanding: {
        title: "Understanding", evidence: [clientEvidence],
        blocks: [{ type: "requirements", items: [{ id: "REQ-1", requirement: "Need", response: "We comply", status: "confirmed", evidenceIds: ["E1"] }] }],
      },
      benefits: {
        title: "Benefits", evidence: [clientEvidence],
        blocks: [{ type: "requirements", items: [{ id: "REQ-1", requirement: "Need", response: "Proposed capability", status: "proposed", evidenceIds: ["E1"] }] }],
      },
    };
    const reconciled = reconcileRequirementStatuses(draft);
    for (const section of Object.values(reconciled)) {
      expect(section.blocks?.[0]).toMatchObject({ items: [{ status: "proposed" }] });
    }
  });

  it("preserves typed registers but removes repeated narrative and consolidates evidence", () => {
    const repeated = "The proposed platform integrates operational information across all sites and improves traceability for management reporting.";
    const draft: ProposalDraft = {
      first: { title: "First", evidence: [clientEvidence], blocks: [{ type: "paragraph", text: repeated, evidenceIds: ["E1"], requirementIds: [] }] },
      second: { title: "Second", evidence: [clientEvidence], blocks: [
        { type: "paragraph", text: repeated, evidenceIds: ["E1"], requirementIds: [] },
        { type: "assumptions", items: [{ statement: repeated, category: "assumption", evidenceIds: ["E1"] }] },
      ] },
    };
    const finalized = finalizeProposalDraft(draft);
    expect(finalized.second.blocks).toHaveLength(0);
    expect(finalized.first.blocks?.some((block) => block.type === "assumptions")).toBe(true);
    expect(collectProposalEvidence(finalized)).toEqual([clientEvidence]);
  });

  it("semantically consolidates near-duplicate assumptions and preserves their evidence", () => {
    const secondEvidence = { ...clientEvidence, sourceId: "E2", excerpt: "Integration dependency" };
    const draft: ProposalDraft = {
      scope: { title: "Scope", evidence: [clientEvidence], blocks: [{
        type: "assumptions", items: [{ statement: "The client will provide timely access to integration systems and technical owners.", category: "dependency", evidenceIds: ["E1"] }],
      }] },
      assumptions: { title: "Assumptions", evidence: [secondEvidence], blocks: [{
        type: "assumptions", items: [{ statement: "Timely access to the integration system and its technical owner will be provided by the client.", category: "dependency", evidenceIds: ["E2"] }],
      }] },
    };

    const finalized = finalizeProposalDraft(draft);
    const register = finalized.assumptions.blocks?.find((block) => block.type === "assumptions");
    expect(register).toMatchObject({ type: "assumptions", items: [{ evidenceIds: ["E1", "E2"] }] });
    if (register?.type === "assumptions") expect(register.items).toHaveLength(1);
  });
});
