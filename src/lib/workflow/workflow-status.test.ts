import { describe, expect, it } from "vitest";
import { deriveWorkflowStatus, resolveWorkflowError, workflowStageForNode, workflowStatusMessage } from "./workflow-status";

describe("workflow status", () => {
  it("distinguishes both human-input checkpoints from running work", () => {
    expect(deriveWorkflowStatus({ hasState: true, nextNodes: ["retrieveCompanyKnowledgeNode"] })).toBe("waiting_for_input");
    expect(deriveWorkflowStatus({ hasState: true, nextNodes: ["managerReviewGateNode"] })).toBe("waiting_for_input");
    expect(deriveWorkflowStatus({ hasState: true, nextNodes: ["requirementAnalysisNode"] })).toBe("running");
  });

  it("makes persisted errors retryable without confusing them with completion", () => {
    expect(deriveWorkflowStatus({
      hasState: true,
      nextNodes: ["generateProposalSectionNode"],
      error: { message: "timeout", node: "generateProposalSectionNode", requestId: "r1", occurredAt: "now", retryable: true },
    })).toBe("failed");
  });

  it("recognizes a failed LangGraph task when the route did not save workflowError", () => {
    const error = resolveWorkflowError(null, [
      { name: "generateProposalSectionNode", error: { message: "Invalid structured output schema" } },
    ], "2026-09-18T15:00:00Z");
    expect(error).toMatchObject({ node: "generateProposalSectionNode", message: "Invalid structured output schema", retryable: true });
    expect(deriveWorkflowStatus({ hasState: true, nextNodes: ["generateProposalSectionNode"], error })).toBe("failed");
    expect(resolveWorkflowError(null, [{ name: "generateProposalSectionNode" }])).toBeNull();
  });

  it("marks only an empty/exported graph as completed", () => {
    expect(deriveWorkflowStatus({ hasState: true, nextNodes: [] })).toBe("completed");
    expect(workflowStageForNode("retrieveCompanyKnowledgeNode")).toBe(5);
    expect(workflowStageForNode("generateProposalSectionNode")).toBe(6);
    expect(workflowStageForNode("aiReviewNode")).toBe(7);
    expect(workflowStatusMessage("aiReviewNode")).toBe("Evaluating proposal quality");
  });
});
