import { afterEach, expect, it, vi } from "vitest";
import { systemPrompt } from "./prompt-config";

afterEach(() => vi.unstubAllEnvs());
it("adds the small-local contract only for a local profile", () => {
  vi.stubEnv("AI_PROVIDER", "lmstudio"); vi.stubEnv("EMBEDDING_PROVIDER", "lmstudio");
  expect(systemPrompt("Base")).toContain("LOCAL MODEL CONTRACT");
  vi.stubEnv("AI_PROVIDER", "openai"); vi.stubEnv("EMBEDDING_PROVIDER", "openai");
  expect(systemPrompt("Base")).toBe("Base");
});
