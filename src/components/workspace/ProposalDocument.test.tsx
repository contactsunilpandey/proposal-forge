import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProposalDocument } from "./ProposalDocument";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const draft = {
  summary: {
    title: "Executive Summary",
    summary: "Current proposal summary",
    blocks: [
      {
        type: "paragraph" as const,
        text: "The proposed service meets the documented requirements.",
        evidenceIds: [],
        requirementIds: [],
      },
    ],
    evidence: [],
  },
};

describe("proposal document actions", () => {
  it("offers draft exports and copies only proposal content", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    render(
      <ProposalDocument
        draft={draft}
        proposalId="proposal-1"
        title="Northstar Proposal"
        version="0.9"
      />,
    );
    expect(screen.getByText("Draft — not approved")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Download internal draft DOCX" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy proposal" }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(writeText.mock.calls[0][0]).toContain("documented requirements");
    expect(writeText.mock.calls[0][0]).not.toContain("Download internal draft DOCX");
  });
});
