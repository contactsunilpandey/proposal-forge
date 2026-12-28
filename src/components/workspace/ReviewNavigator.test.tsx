import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ReviewNavigator } from "./ReviewNavigator";

afterEach(cleanup);

describe("ReviewNavigator", () => {
  it("marks Overview & search active while its panel is open", () => {
    render(<ReviewNavigator items={[{ id: "QF-1", label: "Finding", done: false }]} selected="QF-1" onSelect={vi.fn()} revisit={[]} onRevisit={vi.fn()} />);
    const button = screen.getByRole("button", { name: "Overview & search" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByPlaceholderText("Search questions and answers")).toBeTruthy();
  });
});
