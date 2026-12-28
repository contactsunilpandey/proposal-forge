import { describe, expect, it } from "vitest";
import { prompts, validatePromptConfig } from "./prompt-config";

describe("prompt configuration", () => {
  it("validates the published prompt file and its required placeholders", () => {
    expect(() => validatePromptConfig(prompts)).not.toThrow();
    expect(prompts.version).toBe("2.0.0");
  });

  it("fails fast when a manager edit removes a required placeholder", () => {
    const invalid = { ...prompts, gapAnalysisNodeUser: "Analyze requirements." };
    expect(() => validatePromptConfig(invalid)).toThrow(/\{requirements\}/);
  });

  it("fails fast when a required prompt becomes empty", () => {
    const invalid = { ...prompts, aiReviewNodeSystem: "" };
    expect(() => validatePromptConfig(invalid)).toThrow(/aiReviewNodeSystem/);
  });
});
