import { afterEach, describe, expect, it, vi } from "vitest";
import type { RuntimeSelection } from "./runtime-selection";

const mockSelection = vi.fn<() => RuntimeSelection>(() => "configured");
vi.mock("./runtime-selection", () => ({
  runtimeSelection: () => mockSelection(),
}));

import { runtimeProfile } from "./runtime-profile";

describe("runtime AI profile", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    mockSelection.mockReturnValue("configured");
  });
  it("creates the approved LM Studio profile", () => {
    vi.stubEnv("AI_PROVIDER", "lmstudio"); vi.stubEnv("AI_LOCAL_ONLY", "true"); vi.stubEnv("EMBEDDING_PROVIDER", "lmstudio"); vi.stubEnv("OPENAI_MODEL", "must-not-leak-into-local-profile"); vi.stubEnv("LMSTUDIO_API_KEY", "local-test-token");
    expect(runtimeProfile()).toMatchObject({ provider: "lmstudio", model: "qwen/qwen3-4b-2507", apiKey: "local-test-token", embeddingModel: "text-embedding-nomic-embed-text-v1.5", embeddingDimensions: 768, localOnly: true, promptProfile: "small-local" });
  });
  it("keeps unauthenticated local servers compatible", () => {
    vi.stubEnv("AI_PROVIDER", "lmstudio"); vi.stubEnv("AI_LOCAL_ONLY", "true"); vi.stubEnv("EMBEDDING_PROVIDER", "lmstudio"); vi.stubEnv("LMSTUDIO_API_KEY", "");
    expect(runtimeProfile().apiKey).toBe("lmstudio");
  });
  it("prevents accidental paid routing in local-only mode", () => {
    vi.stubEnv("AI_PROVIDER", "openai"); vi.stubEnv("AI_LOCAL_ONLY", "true");
    expect(() => runtimeProfile()).toThrow("requires local model and embedding providers");
  });
  it.each([
    ["gemini", "https://generativelanguage.googleapis.com/v1beta/openai/", "gemini-key"],
    ["grok", "https://api.x.ai/v1", "xai-key"],
  ] as const)("configures the %s OpenAI-compatible adapter", (provider, baseURL, key) => {
    vi.stubEnv("AI_PROVIDER", provider);
    vi.stubEnv("EMBEDDING_PROVIDER", "openai");
    vi.stubEnv(provider === "gemini" ? "GEMINI_API_KEY" : "XAI_API_KEY", key);
    expect(runtimeProfile()).toMatchObject({ provider, baseURL, apiKey: key, promptProfile: "openai" });
  });
  it("requires an endpoint for a custom OpenAI-compatible provider", () => {
    vi.stubEnv("AI_PROVIDER", "openai_compatible");
    vi.stubEnv("AI_BASE_URL", "");
    expect(() => runtimeProfile()).toThrow("AI_BASE_URL is required");
  });
  it("configures gemini chat + local embeddings selection", () => {
    mockSelection.mockReturnValue("gemini");
    vi.stubEnv("AI_PROVIDER", "lmstudio");
    vi.stubEnv("AI_LOCAL_ONLY", "true");
    vi.stubEnv("EMBEDDING_PROVIDER", "lmstudio");
    vi.stubEnv("GEMINI_API_KEY", "gem-key");
    expect(runtimeProfile()).toMatchObject({
      name: "gemini-chat",
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
      apiKey: "gem-key",
      embeddingProvider: "lmstudio",
      embeddingModel: "text-embedding-nomic-embed-text-v1.5",
      embeddingDimensions: 768,
      localOnly: false,
      promptProfile: "openai",
    });
  });
  it("configures gemini-full selection with custom dimensions and GOOGLE_API_KEY fallback", () => {
    mockSelection.mockReturnValue("gemini-full");
    vi.stubEnv("AI_PROVIDER", "lmstudio");
    vi.stubEnv("AI_LOCAL_ONLY", "true");
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("GOOGLE_API_KEY", "google-fallback-key");
    vi.stubEnv("GEMINI_EMBEDDING_DIMENSIONS", "1536");
    expect(runtimeProfile()).toMatchObject({
      name: "gemini-full",
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
      apiKey: "google-fallback-key",
      embeddingProvider: "gemini",
      embeddingModel: "gemini-embedding-001",
      embeddingDimensions: 1536,
      embeddingBaseURL: undefined,
      localOnly: false,
      promptProfile: "openai",
    });
  });
});
