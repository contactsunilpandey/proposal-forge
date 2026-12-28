import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { MessageList } from "./MessageList";
import type { ProposalQualityReport } from "@/lib/proposal/quality-gate";

const qualityReport: ProposalQualityReport = {
  generatedAt: "2026-09-01T00:00:00.000Z",
  blocking: true,
  summary: { blocking: 1, warning: 1, suggestion: 0, requirements: 1, addressed: 0, excluded: 0 },
  coverage: [{ requirementId: "REQ-1", classification: "mandatory", statement: "Audit history", resolution: "unresolved", proposalSectionKeys: [], evidenceIds: [], evidenceStatus: "none" }],
  findings: [
    { id: "QF-BLOCK", severity: "blocking", code: "unsupported_claim", message: "Unsupported commitment", requirementIds: [], evidenceIds: [], sectionKeys: ["summary"] },
    { id: "QF-WARN", severity: "warning", code: "ambiguity", message: "Ambiguous wording", requirementIds: [], evidenceIds: [], sectionKeys: ["summary"] },
  ],
};

describe("manager quality review UI", () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("renders blocker controls, warning controls, coverage navigation, and one consolidated action", () => {
    const apply = vi.fn();
    render(<MessageList
      messages={[]}
      workflowStage={7}
      proposalDraft={{ summary: { title: "Executive Summary", blocks: [] } }}
      qualityReport={qualityReport}
      qualityFindingResolutions={{}}
      setQualityFindingResolutions={vi.fn()}
      onApplyQualityResolutions={apply}
      isRunningWorkflow={false}
      onDownloadProposal={vi.fn()}
    />);

    expect(screen.getByText("Unsupported commitment")).toBeTruthy();
    expect(screen.getByRole("option", { name: "Manager authorize commitment" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Acknowledge warning" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Requirement Coverage Matrix" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Apply resolutions and revalidate all affected checks" }));
    expect(apply).toHaveBeenCalledOnce();
  });

  it("offers the development reopen action only for a completed proposal", () => {
    const reopen = vi.fn();
    const { rerender } = render(<MessageList
      messages={[]}
      workflowStage={7}
      proposalDraft={{ summary: { title: "Executive Summary", blocks: [] } }}
      qualityReport={qualityReport}
      exportUrl="/api/proposal/proposal-1/export?mode=final"
      onReopenManagerReview={reopen}
      isRunningWorkflow={false}
      onDownloadProposal={vi.fn()}
    />);

    fireEvent.click(screen.getByRole("button", { name: "Reopen Manager Review (Dev)" }));
    expect(reopen).toHaveBeenCalledOnce();

    rerender(<MessageList
      messages={[]}
      workflowStage={7}
      proposalDraft={{ summary: { title: "Executive Summary", blocks: [] } }}
      qualityReport={qualityReport}
      exportUrl={null}
      onReopenManagerReview={reopen}
      isRunningWorkflow={false}
      onDownloadProposal={vi.fn()}
    />);
    expect(screen.queryByRole("button", { name: "Reopen Manager Review (Dev)" })).toBeNull();
  });

  it("shows the Release 3 editorial score, explanations, and correction limit", () => {
    render(<MessageList
      messages={[]}
      workflowStage={7}
      proposalDraft={{ deliveryPlan: { title: "Delivery Plan", blocks: [] } }}
      editorialReview={{
        version: "release3-editorial-v1", blocking: true, targetedSectionKeys: ["deliveryPlan"],
        scorecard: { version: "release3-editorial-v1", total: 86, dimensions: { specificity: 20, consistency: 10, concision: 20, readability: 20, commercialPresentation: 16 } },
        findings: [{ id: "ED-1", code: "cross_section_conflict", severity: "blocking", sectionKeys: ["deliveryPlan"], blockLocations: ["deliveryPlan.blocks[0]"], excerpt: "26 weeks versus 32 weeks", explanation: "Material delivery durations disagree.", suggestedAction: "Use one authorized duration." }],
      }}
      editorialCycle={{ completed: 2, maximum: 2, limitReached: true }}
      isRunningWorkflow={false}
      onDownloadProposal={vi.fn()}
    />);
    expect(screen.getByText("Writing quality review")).toBeTruthy();
    expect(screen.getByText("2 of 2")).toBeTruthy();
    expect(screen.getByText("Automatic correction paused")).toBeTruthy();
    expect(screen.getByText(/Use one authorized duration/)).toBeTruthy();
  });
});
