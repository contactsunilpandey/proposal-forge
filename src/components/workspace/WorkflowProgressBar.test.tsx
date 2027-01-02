// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { WorkflowProgressBar } from "./WorkflowProgressBar";

describe("WorkflowProgressBar", () => {
  it("renders Section X of Y progress, model, and checkpoint during drafting", () => {
    render(
      <WorkflowProgressBar
        status="running"
        progress={{
          percent: 60,
          label: "Generating section 6 of 10: Architecture",
          currentNode: "generateProposalSectionNode",
          sectionProgress: { completed: 5, total: 10, currentKey: "architecture", currentTitle: "Architecture" },
          reviewProgress: null,
          lastCheckpointId: "ckpt12345678",
          lastCheckpointAt: "2026-12-25T12:00:00.000Z",
          activeModel: "gemini-3.5-flash",
          startedAt: new Date(Date.now() - 65_000).toISOString(),
        }}
      />,
    );

    expect(screen.getByText("60% — Generating section 6 of 10: Architecture")).toBeTruthy();
    expect(screen.getByText("Model: gemini-3.5-flash")).toBeTruthy();
    expect(screen.getByText("Checkpoint: ckpt1234")).toBeTruthy();
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe("60");
  });

  it("renders 95% waiting for manager review and 100% completed cleanly", () => {
    const { rerender } = render(
      <WorkflowProgressBar
        status="waiting_for_input"
        progress={{
          percent: 95,
          label: "Waiting for manager review",
          currentNode: "managerReviewGateNode",
          sectionProgress: null,
          reviewProgress: null,
          lastCheckpointId: "ckpt95000000",
          lastCheckpointAt: null,
          activeModel: "gemini-3.5-flash",
          startedAt: null,
        }}
      />,
    );
    expect(screen.getByText("95% — Waiting for manager review")).toBeTruthy();

    rerender(
      <WorkflowProgressBar
        status="completed"
        progress={{
          percent: 100,
          label: "Completed",
          currentNode: null,
          sectionProgress: null,
          reviewProgress: null,
          lastCheckpointId: "ckpt10000000",
          lastCheckpointAt: null,
          activeModel: "gemini-3.5-flash",
          startedAt: null,
        }}
      />,
    );
    expect(screen.getByText("100% — Completed")).toBeTruthy();
  });

  it("preserves checkpoint percent when paused after a failure", () => {
    render(
      <WorkflowProgressBar
        status="failed"
        progress={{
          percent: 57,
          label: "Generating section 6 of 14: Architecture",
          currentNode: "generateProposalSectionNode",
          sectionProgress: { completed: 5, total: 14, currentKey: "architecture", currentTitle: "Architecture" },
          reviewProgress: null,
          lastCheckpointId: "ckptfail0001",
          lastCheckpointAt: null,
          activeModel: "gemini-3.5-flash",
          startedAt: null,
        }}
      />,
    );
    expect(screen.getByText("Paused at 57% — Generating section 6 of 14: Architecture")).toBeTruthy();
  });

  it("renders an indeterminate progress bar immediately while running before first checkpoint", () => {
    render(
      <WorkflowProgressBar
        status="running"
        progress={null}
        fallbackMessage="Analyzing RFP requirements…"
      />,
    );

    expect(screen.getByText("Analyzing RFP requirements…")).toBeTruthy();
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBeNull();
  });

  it("shows interrupted badge, detail message, and no elapsed timer when a run was interrupted", () => {
    render(
      <WorkflowProgressBar
        status="failed"
        executionState="interrupted"
        statusDetail='Previous run was interrupted during "Evaluating proposal quality". Click Retry from checkpoint to resume.'
        progress={{
          percent: 82,
          label: "Evaluating proposal quality",
          currentNode: "aiReviewNode",
          sectionProgress: null,
          reviewProgress: null,
          lastCheckpointId: "1f205079abcd",
          lastCheckpointAt: "2026-12-31T10:47:48.684Z",
          activeModel: "gemini-3.5-flash",
          startedAt: null,
        }}
      />,
    );

    expect(screen.getByTestId("workflow-execution-badge").textContent).toBe("Interrupted · No active run");
    expect(screen.getByText(/Previous run was interrupted/)).toBeTruthy();
    expect(screen.queryByText(/Elapsed:/)).toBeNull();
  });

  it("shows worker offline warning and pauses elapsed timer when queued with no online worker", () => {
    render(
      <WorkflowProgressBar
        status="running"
        executionState="worker_offline"
        statusDetail="Queued for background execution, but no background worker is online."
        progress={{
          percent: 40,
          label: "Preparing proposal structure",
          currentNode: "initializeProposalDraftNode",
          sectionProgress: null,
          reviewProgress: null,
          lastCheckpointId: "ckptq0001",
          lastCheckpointAt: "2026-12-31T10:47:48.684Z",
          activeModel: "gemini-3.5-flash",
          startedAt: "2026-12-31T10:47:48.684Z",
        }}
      />,
    );

    expect(screen.getByTestId("workflow-execution-badge").textContent).toBe("Stalled · Worker offline");
    expect(screen.getByText(/no background worker is online/)).toBeTruthy();
    expect(screen.queryByText(/Elapsed:/)).toBeNull();
  });

  it("renders live AI call progress during long-running stages", () => {
    render(
      <WorkflowProgressBar
        status="running"
        executionState="direct"
        progress={{
          percent: 82,
          label: "Evaluating proposal quality",
          currentNode: "aiReviewNode",
          sectionProgress: null,
          reviewProgress: null,
          lastCheckpointId: "1f205079abcd",
          lastCheckpointAt: "2027-01-02T07:09:25.000Z",
          activeModel: "gemini-3.5-flash",
          startedAt: new Date(Date.now() - 45_000).toISOString(),
          liveActivity: {
            completedCalls: 4,
            failedCalls: 1,
            lastNode: "claimReviewBatch",
            lastSection: "understanding",
            lastModel: "gemini-3.5-flash-lite",
            lastStatus: "succeeded",
            lastErrorCode: null,
            lastEventAt: new Date().toISOString(),
          },
        }}
      />,
    );

    const live = screen.getByTestId("workflow-live-activity");
    expect(live.textContent).toContain("4 succeeded");
    expect(live.textContent).toContain("1 failed");
    expect(live.textContent).toContain("claimReviewBatch (understanding) via gemini-3.5-flash-lite");
  });
});
