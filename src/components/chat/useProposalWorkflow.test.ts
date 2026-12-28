import { describe, expect, it } from "vitest";
import { isRecoverableWorkflowState } from "./useProposalWorkflow";

describe("proposal workflow transport recovery", () => {
  it("continues from checkpointed active or completed states after a browser fetch failure", () => {
    expect(isRecoverableWorkflowState({ status: "running" })).toBe(true);
    expect(isRecoverableWorkflowState({ status: "waiting_for_input", waitingFor: "manager_review" })).toBe(true);
    expect(isRecoverableWorkflowState({ status: "completed" })).toBe(true);
  });

  it("does not hide a genuinely failed or missing workflow", () => {
    expect(isRecoverableWorkflowState({ status: "failed" })).toBe(false);
    expect(isRecoverableWorkflowState(undefined)).toBe(false);
  });
});
