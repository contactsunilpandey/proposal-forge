import { describe, expect, it } from "vitest";
import { humanizeReviewError } from "./FeedbackDialog";

describe("review feedback messages", () => {
  it("converts technical maximum-length validation into actionable language", () => {
    expect(humanizeReviewError('[{"message":"String must contain at most 1800 character(s)"}]')).toEqual({
      title: "Passage edit is too long", message: "Maximum length is 1,800 characters.", action: "Shorten the edit before continuing.",
    });
  });
});
