import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { WorkflowStagesPanel } from "./WorkflowStagesPanel";

afterEach(cleanup);

describe("workflow stage presentation", () => {
  it("shows progress and renders structured human input without JSON outside JSON view", () => {
    render(
      <WorkflowStagesPanel
        isOpen
        onClose={() => {}}
        stages={[
          { name: "Parse RFP", input: {}, output: {}, status: "completed" },
          {
            name: "User clarification",
            input: {},
            output: {},
            status: "waiting_for_input",
            humanInput: {
              "Gap decisions (user)": {
                G6: {
                  handling: "resolve_during_discovery",
                  resolution: "Confirm service inventory during Discovery.",
                },
              },
            },
          },
        ]}
      />,
    );
    expect(screen.getByText("50% complete")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Human Input/ }));
    expect(screen.getByText("Handling")).toBeTruthy();
    expect(screen.getByText("resolve_during_discovery")).toBeTruthy();
    expect(screen.queryByText(/\{\s*"handling"/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "JSON" }));
    expect(
      screen.getByText(/"handling": "resolve_during_discovery"/),
    ).toBeTruthy();
  });
});
