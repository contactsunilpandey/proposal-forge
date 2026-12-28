import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatOpenAI } from "@langchain/openai";
import { ChatAnthropic } from "@langchain/anthropic";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { createConfiguredChatModel, sanitizeGeminiSchema } from "./chat-model";

describe("createConfiguredChatModel", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("returns native ChatGoogleGenerativeAI for gemini provider and strips FSM-heavy schema constraints", () => {
    vi.stubEnv("AI_PROVIDER", "gemini");
    vi.stubEnv("AI_MODEL", "gemini-3.5-flash-lite");
    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");
    vi.stubEnv("AI_LOCAL_ONLY", "false");

    const model = createConfiguredChatModel("primary", 0.1);
    expect(model).toBeInstanceOf(ChatGoogleGenerativeAI);

    const sanitized = sanitizeGeminiSchema({
      type: "object",
      properties: {
        gaps: {
          type: "array",
          minItems: 1,
          maxItems: 100,
          items: {
            type: "object",
            properties: {
              summary: { type: "string", minLength: 1, maxLength: 800 },
              score: { type: "number", minimum: 0, maximum: 20 },
            },
          },
        },
      },
    });
    expect(sanitized).toEqual({
      type: "object",
      properties: {
        gaps: {
          type: "array",
          items: {
            type: "object",
            properties: {
              summary: { type: "string" },
              score: { type: "number" },
            },
          },
        },
      },
    });
  });

  it("returns ChatAnthropic for anthropic provider", () => {
    vi.stubEnv("AI_PROVIDER", "anthropic");
    vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic-key");
    vi.stubEnv("AI_LOCAL_ONLY", "false");

    const model = createConfiguredChatModel("primary", 0.2);
    expect(model).toBeInstanceOf(ChatAnthropic);
  });

  it("returns ChatOpenAI for openai and lmstudio providers", () => {
    vi.stubEnv("AI_PROVIDER", "lmstudio");
    vi.stubEnv("AI_LOCAL_ONLY", "true");
    vi.stubEnv("EMBEDDING_PROVIDER", "lmstudio");

    const model = createConfiguredChatModel("primary", 0.2);
    expect(model).toBeInstanceOf(ChatOpenAI);
  });
});
