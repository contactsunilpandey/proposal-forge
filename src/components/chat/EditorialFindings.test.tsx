import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { EditorialFindings } from "./EditorialFindings";
import { evaluateEditorialQuality } from "@/lib/proposal/editorial-review";
import { afterEach } from "vitest";
afterEach(cleanup);
const p = (text: string) => ({
  type: "paragraph" as const,
  text,
  evidenceIds: [],
  requirementIds: [],
});
const draft = {
  a: { title: "Solution", blocks: [p("Our world-class integration.")] },
  b: { title: "Delivery", blocks: [p("A seamless handover.")] },
};
describe("editorial manager controls", () => {
  it("groups warnings with per-passage details and dispatches a separate signed action", () => {
    const report = evaluateEditorialQuality(draft);
    const onResolve = vi.fn();
    render(
      <EditorialFindings
        draft={draft}
        report={report}
        disabled={false}
        onResolve={onResolve}
      />,
    );
    expect(screen.getAllByText("generic language")).toHaveLength(2);
    expect(screen.getByText("Solution — 1 passage")).toBeTruthy();
    expect(screen.getByText("Delivery — 1 passage")).toBeTruthy();
    expect(
      screen.getAllByText("Our world-class integration.").length,
    ).toBeGreaterThan(0);
    const group = screen.getAllByText("generic language")[0];
    fireEvent.click(group);
    fireEvent.click(screen.getAllByRole("button", { name: "Accept as-is" })[0]);
    expect(onResolve).toHaveBeenCalledWith(report.findings[0].id, {
      action: "accept",
      fingerprint: report.findings[0].fingerprint,
    });
  });
  it("restores acceptance and supports manual passage editing at the cycle limit", () => {
    const report = evaluateEditorialQuality(draft);
    const finding = report.findings[0];
    const onResolve = vi.fn();
    render(
      <EditorialFindings
        draft={draft}
        report={report}
        disabled={false}
        onResolve={onResolve}
        cycle={{ completed: 2, maximum: 2, limitReached: true }}
        resolutions={{
          [finding.id]: {
            action: "accept",
            fingerprint: finding.fingerprint!,
            resolvedAt: "today",
          },
        }}
      />,
    );
    fireEvent.click(screen.getAllByText("generic language")[0]);
    expect(screen.getByText("Accepted as-is")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change decision / Reopen finding" }));
    expect(onResolve).toHaveBeenCalledWith(finding.id, { action: "reopen", fingerprint: finding.fingerprint });
    expect(screen.getByText("Automatic correction paused")).toBeTruthy();
    expect(
      (
        screen.getAllByRole("button", {
          name: "Apply suggested fix",
        })[0] as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    fireEvent.click(
      screen.getAllByRole("button", { name: "Edit manually" })[0],
    );
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "Our integration." },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Save passage edits & recheck" }),
    );
    expect(onResolve).toHaveBeenCalledWith(
      finding.id,
      expect.objectContaining({
        action: "manual",
        patches: [
          {
            location: "a.blocks[0]",
            before: "Our world-class integration.",
            after: "Our integration.",
          },
        ],
      }),
    );
  });
});
