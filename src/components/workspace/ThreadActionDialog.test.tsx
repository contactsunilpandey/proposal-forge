// @vitest-environment jsdom
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ThreadActionDialog } from "./ThreadActionDialog";

vi.mock("./Dialog", () => ({
  Dialog: ({ title, children }: { title: string; children: React.ReactNode }) => (
    <section aria-label={title}>{children}</section>
  ),
}));

describe("permanent thread deletion confirmation", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("keeps deletion disabled until the exact title is entered", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const completed = vi.fn();
    render(
      <ThreadActionDialog
        thread={{ id: "proposal-1", title: "Northstar proposal" }}
        action="delete"
        onClose={vi.fn()}
        onComplete={completed}
        onError={vi.fn()}
      />,
    );
    const button = screen.getByRole("button", { name: "Delete permanently" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Proposal title confirmation"), {
      target: { value: "Northstar proposal" },
    });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(button);
    await waitFor(() => expect(completed).toHaveBeenCalledWith(true));
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({
      action: "delete",
      confirmation: "Northstar proposal",
    });
  });
});
