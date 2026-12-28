import { afterEach, describe, expect, it, vi } from "vitest";
import { activeEmbeddingProfile, configuredEmbeddingProfiles } from "./embedding-profiles";

describe("embedding profiles", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("assigns stable identity and preserves the legacy active table", () => {
    vi.stubEnv("AI_PROVIDER", "lmstudio");
    vi.stubEnv("EMBEDDING_PROVIDER", "lmstudio");
    const first = activeEmbeddingProfile();
    const second = activeEmbeddingProfile();
    expect(first.id).toBe(second.id);
    expect(first.tableName).toBe("langchain_chunks");
  });

  it("allows parallel profiles only on isolated tables", () => {
    vi.stubEnv("AI_PROVIDER", "lmstudio");
    vi.stubEnv("EMBEDDING_PROVIDER", "lmstudio");
    vi.stubEnv("EMBEDDING_PROFILES_JSON", JSON.stringify([{
      id: "openai-1536-v1", provider: "openai", model: "text-embedding-3-small",
      dimensions: 1536, tableName: "langchain_chunks_openai_1536", chunkingVersion: "v1",
    }]));
    expect(configuredEmbeddingProfiles()).toHaveLength(2);
  });

  it("rejects profiles that could mix embeddings in one table", () => {
    vi.stubEnv("AI_PROVIDER", "lmstudio");
    vi.stubEnv("EMBEDDING_PROVIDER", "lmstudio");
    vi.stubEnv("EMBEDDING_PROFILES_JSON", JSON.stringify([{
      id: "different", provider: "openai", model: "text-embedding-3-small",
      dimensions: 1536, tableName: "langchain_chunks", chunkingVersion: "v1",
    }]));
    expect(() => configuredEmbeddingProfiles()).toThrow("must not share table");
  });
});
