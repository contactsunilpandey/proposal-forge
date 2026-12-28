import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { ClarificationReview } from "./ClarificationReview";
import { emptyReviewDraft } from "@/lib/workflow/review-draft";
function Harness() {
  const [draft, setDraft] = React.useState<ReturnType<typeof emptyReviewDraft>>(
    {
      ...emptyReviewDraft(),
      position: "question:Question 67",
      answers: {
        "Question 10": "Earlier answer",
        "Question 67": "Current draft",
      },
    },
  );
  return (
    <ClarificationReview
      questions={Array.from({ length: 70 }, (_, i) => "Question " + (i + 1))}
      gaps={[]}
      selectedGapIds={[]}
      draft={draft}
      onChange={setDraft}
    />
  );
}
describe("nonsequential review", () => {
  it("jumps, returns and inserts an earlier answer without losing current text", () => {
    render(<Harness />);
    expect(
      (
        screen.getByLabelText(
          "Answer or documented resolution",
        ) as HTMLTextAreaElement
      ).value,
    ).toBe("Current draft");
    fireEvent.change(screen.getByLabelText("Jump to item"), {
      target: { value: "10" },
    });
    expect(
      (
        screen.getByLabelText(
          "Answer or documented resolution",
        ) as HTMLTextAreaElement
      ).value,
    ).toBe("Earlier answer");
    fireEvent.change(screen.getByLabelText("Jump to item"), {
      target: { value: "67" },
    });
    fireEvent.click(screen.getByText("Reuse an earlier answer"));
    fireEvent.change(screen.getByLabelText("Earlier answer"), {
      target: { value: "Question 10" },
    });
    fireEvent.click(screen.getByText("Insert answer into current draft"));
    expect(
      (
        screen.getByLabelText(
          "Answer or documented resolution",
        ) as HTMLTextAreaElement
      ).value,
    ).toBe("Current draft\n\nEarlier answer");
    fireEvent.click(screen.getByText("Previous"));
    expect(screen.getByText("Item 66 of 70")).toBeTruthy();
  });

  it("auto-fills unanswered clarification questions with development test data", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Dev safe-fill clarifications" }));
    fireEvent.change(screen.getByLabelText("Jump to item"), { target: { value: "1" } });
    expect((screen.getByLabelText("Answer or documented resolution") as HTMLTextAreaElement).value)
      .toBe("Not established in the supplied source documents. Treat this as an unresolved Discovery item and do not invent a value or supplier commitment.");
  });
});
