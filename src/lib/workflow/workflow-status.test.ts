import { describe, expect, it } from "vitest";
import {
  deriveWorkflowStatus,
  interruptedRunError,
  resolveWorkflowError,
  workflowStageForNode,
  workflowStatusMessage,
} from "./workflow-status";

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

  it("treats an automated checkpoint with no active execution as an interrupted retryable failure", () => {
    expect(
      deriveWorkflowStatus({
        hasState: true,
        nextNodes: ["aiReviewNode"],
        hasActiveExecution: false,
      }),
    ).toBe("failed");

    // Human-input gates remain waiting_for_input even with no active execution
    expect(
      deriveWorkflowStatus({
        hasState: true,
        nextNodes: ["managerReviewGateNode"],
        hasActiveExecution: false,
      }),
    ).toBe("waiting_for_input");

    // Active execution keeps status running
    expect(
      deriveWorkflowStatus({
        hasState: true,
        nextNodes: ["aiReviewNode"],
        hasActiveExecution: true,
      }),
    ).toBe("running");

    const err = interruptedRunError("aiReviewNode", "2026-12-31T10:47:48.684Z");
    expect(err.retryable).toBe(true);
    expect(err.node).toBe("aiReviewNode");
    expect(err.message).toContain("Evaluating proposal quality");
  });
});
