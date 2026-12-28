import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { AppSidebar } from "./AppSidebar";

vi.mock("./Dialog", () => ({ Dialog: ({ title, children }: { title: string; children: ReactNode }) => <section aria-label={title}>{children}</section> }));

describe("proposal action menu", () => {
  it("renders outside the scrolling sidebar and opens permanent-delete confirmation", () => {
    const { container } = render(<AppSidebar open onToggle={vi.fn()} page="workspace" threads={[{ id: "proposal-1", title: "Orion proposal" }]} active="proposal-1" onPage={vi.fn()} onOpen={vi.fn()} onNew={vi.fn()} onRefresh={vi.fn()} onDeleted={vi.fn()} onError={vi.fn()} userRole="author"/>);
    fireEvent.click(screen.getByRole("button", { name: "Actions for Orion proposal" }));
    const menu = screen.getByRole("menu");
    expect(document.body.contains(menu)).toBe(true);
    expect(container.querySelector(".thread-popover")).toBeNull();
    expect(screen.getByRole("menuitem", { name: "Workflow details" })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete permanently" }));
    expect(screen.getByRole("region", { name: "Delete proposal permanently?" })).toBeTruthy();
  });
});
