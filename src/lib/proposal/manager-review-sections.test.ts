import { describe, expect, it } from "vitest";
import { managerReviewSections, REQUIREMENT_COVERAGE_MATRIX_KEY } from "./manager-review-sections";

describe("manager review section navigation", () => {
  it("includes Requirement Coverage Matrix when coverage is available", () => {
    const sections = managerReviewSections({ executiveSummary: { title: "Executive Summary" } }, true);
    expect(sections).toContainEqual({
      key: REQUIREMENT_COVERAGE_MATRIX_KEY,
      title: "Requirement Coverage Matrix",
      kind: "coverage",
    });
  });
});
