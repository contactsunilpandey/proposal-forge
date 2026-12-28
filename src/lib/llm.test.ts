import { afterEach, describe, expect, it, vi } from "vitest";
import { getLanguageModel } from "./llm";

describe("getLanguageModel", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("returns a chat-completions language model for gemini without throwing", () => {
    vi.stubEnv("AI_PROVIDER", "gemini");
    vi.stubEnv("AI_MODEL", "gemini-3.5-flash-lite");
    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");
    vi.stubEnv("AI_LOCAL_ONLY", "false");

    const model = getLanguageModel();
    expect(model).toBeDefined();
    expect(model.modelId).toBe("gemini-3.5-flash-lite");
    expect(model.provider).toBe("openai.chat");
  });
});
