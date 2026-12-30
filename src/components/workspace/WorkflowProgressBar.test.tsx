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
});
