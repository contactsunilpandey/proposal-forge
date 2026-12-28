import { describe, expect, it } from "vitest";
import { deriveWorkflowProgress } from "./workflow-progress";
import type { ProposalDraft } from "./state";

function makeDraft(total: number, completed: number): ProposalDraft {
  const draft: ProposalDraft = {};
  for (let i = 1; i <= total; i += 1) {
    draft[`sec${i}`] = {
      title: `Section ${i}`,
      ...(i <= completed
        ? { blocks: [{ type: "paragraph", text: `Content ${i}`, evidenceIds: [], requirementIds: [] }] }
        : {}),
    };
  }
  return draft;
}

describe("deriveWorkflowProgress", () => {
  it("returns 0% when no checkpoint state exists", () => {
    expect(deriveWorkflowProgress({ hasState: false })).toMatchObject({
      percent: 0,
      label: "Not started",
      currentNode: null,
      sectionProgress: null,
      reviewProgress: null,
    });
  });

  it("maps pre-drafting nodes and clarification interrupt deterministically", () => {
    expect(deriveWorkflowProgress({ hasState: true, nextNodes: ["generateTitleNode"] }).percent).toBe(5);
    expect(deriveWorkflowProgress({ hasState: true, nextNodes: ["requirementAnalysisNode"] }).percent).toBe(10);
    expect(deriveWorkflowProgress({ hasState: true, nextNodes: ["gapAnalysisNode"] }).percent).toBe(15);
    expect(deriveWorkflowProgress({ hasState: true, nextNodes: ["retrieveSimilarProposalsNode"] }).percent).toBe(20);
    expect(deriveWorkflowProgress({ hasState: true, nextNodes: ["clarificationQuestionsNode"] }).percent).toBe(25);
    expect(deriveWorkflowProgress({ hasState: true, nextNodes: ["retrieveCompanyKnowledgeNode"] })).toMatchObject({
      percent: 30,
      label: "Waiting for clarification answers",
    });
    expect(deriveWorkflowProgress({ hasState: true, nextNodes: ["retrieveCostingNode"] }).percent).toBe(35);
    expect(deriveWorkflowProgress({ hasState: true, nextNodes: ["initializeProposalDraftNode"] }).percent).toBe(40);
  });

  it("interpolates Section X of Y between 40% and 80% during drafting", () => {
    const progress = deriveWorkflowProgress({
      hasState: true,
      nextNodes: ["generateProposalSectionNode"],
      proposalDraft: makeDraft(10, 5),
      currentSection: "sec6",
      sectionsToGenerate: ["sec6", "sec7", "sec8", "sec9", "sec10"],
      lastCheckpointId: "ckpt-abc12345",
      activeModel: "gemini-3.5-flash",
    });
    expect(progress.percent).toBe(60);
    expect(progress.label).toBe("Generating section 6 of 10: Section 6");
    expect(progress.sectionProgress).toEqual({
      completed: 5,
      total: 10,
      currentKey: "sec6",
      currentTitle: "Section 6",
    });
    expect(progress.lastCheckpointId).toBe("ckpt-abc12345");
    expect(progress.activeModel).toBe("gemini-3.5-flash");
  });

  it("interpolates aiReviewNode passage progress between 80% and 94%", () => {
    const p = deriveWorkflowProgress({
      hasState: true,
      nextNodes: ["aiReviewNode"],
      semanticReviewStatus: { total: 400, reviewed: 200, pending: 200 },
    });
    expect(p.percent).toBe(87);
    expect(p.label).toBe("Evaluating proposal quality (200 of 400 passages)");
    expect(p.reviewProgress).toEqual({ reviewed: 200, total: 400 });
  });

  it("reports 95% at managerReviewGateNode and 100% only after approval + exportUrl", () => {
    const managerWait = deriveWorkflowProgress({
      hasState: true,
      nextNodes: ["managerReviewGateNode"],
      proposalDraft: makeDraft(14, 14),
    });
    expect(managerWait.percent).toBe(95);
    expect(managerWait.label).toBe("Waiting for manager review");

    const exporting = deriveWorkflowProgress({
      hasState: true,
      nextNodes: ["exportDocumentNode"],
      proposalDraft: makeDraft(14, 14),
    });
    expect(exporting.percent).toBe(98);

    const completed = deriveWorkflowProgress({
      hasState: true,
      nextNodes: [],
      exportUrl: "/api/proposal/123/export",
      proposalDraft: makeDraft(14, 14),
    });
    expect(completed.percent).toBe(100);
    expect(completed.label).toBe("Completed");
  });

  it("never derives percent from elapsed time (identical across different startedAt values)", () => {
    const early = deriveWorkflowProgress({
      hasState: true,
      nextNodes: ["generateProposalSectionNode"],
      proposalDraft: makeDraft(14, 7),
      currentSection: "sec8",
      startedAt: "2026-12-25T10:00:00.000Z",
    });
    const hoursLater = deriveWorkflowProgress({
      hasState: true,
      nextNodes: ["generateProposalSectionNode"],
      proposalDraft: makeDraft(14, 7),
      currentSection: "sec8",
      startedAt: "2026-12-25T01:00:00.000Z",
    });
    expect(early.percent).toBe(hoursLater.percent);
    expect(early.percent).toBe(60);
  });
});
