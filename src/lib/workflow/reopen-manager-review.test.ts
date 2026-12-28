import { describe, expect, it } from "vitest";
import { buildReopenManagerReviewUpdate, isPreResolutionManagerReview, managerReviewCoverageScore, REOPEN_MANAGER_REVIEW_AS_NODE } from "./reopen-manager-review";

describe("reopen manager review", () => {
  it("only invalidates finalization state and resumes from the saved AI review checkpoint", () => {
    const completedState = {
      proposalDraft: { summary: { title: "Saved proposal" } },
      finalProposal: { summary: { title: "Saved proposal" } },
      qualityReport: { blocking: false, findings: [{ id: "QF-1" }] },
      qualityFindingResolutions: { "QF-1": { action: "acknowledge_warning", note: "Reviewed" } },
      managerApproved: true,
      exportUrl: "/api/proposal/proposal-1/export?mode=final",
      workflowStatus: "completed",
    };

    const recomputedQualityReport = { blocking: true, findings: [{ id: "QF-1" }] };
    const reopenedState = { ...completedState, ...buildReopenManagerReviewUpdate(recomputedQualityReport) };

    expect(REOPEN_MANAGER_REVIEW_AS_NODE).toBe("aiReviewNode");
    expect(reopenedState.proposalDraft).toBe(completedState.proposalDraft);
    expect(reopenedState.finalProposal).toBe(completedState.finalProposal);
    expect(reopenedState.qualityReport).toBe(recomputedQualityReport);
    expect(reopenedState.qualityFindingResolutions).toStrictEqual({});
    expect(reopenedState).toMatchObject({ managerApproved: false, exportUrl: "", workflowStatus: "running", workflowError: null });
  });

  it("recognizes a saved pre-resolution Manager Review checkpoint", () => {
    expect(isPreResolutionManagerReview({
      next: ["managerReviewGateNode"],
      values: { proposalDraft: { summary: {} }, qualityReport: { summary: { blocking: 3 }, findings: [] }, managerApproved: false },
    })).toBe(true);
    expect(isPreResolutionManagerReview({ next: [], values: { proposalDraft: {}, qualityReport: { findings: [{}] }, managerApproved: true } })).toBe(false);
  });

  it("scores historical reviews by preserved requirement coverage", () => {
    expect(managerReviewCoverageScore({ values: { qualityReport: { summary: { addressed: 40 } } } })).toBe(40);
    expect(managerReviewCoverageScore({ values: { qualityReport: { summary: { addressed: 29 } } } })).toBe(29);
  });
});
