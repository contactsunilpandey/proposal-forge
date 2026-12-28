import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenAIEmbeddings } from "@langchain/openai";
import { getLangChainEmbeddingModel } from "./embeddings";

describe("getLangChainEmbeddingModel", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("configures OpenAI-compatible Gemini embeddings with dimensions and GEMINI_API_KEY", () => {
    vi.stubEnv("AI_PROVIDER", "gemini");
    vi.stubEnv("EMBEDDING_PROVIDER", "gemini");
    vi.stubEnv("EMBEDDING_MODEL", "gemini-embedding-001");
    vi.stubEnv("EMBEDDING_DIMENSIONS", "768");
    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");
    vi.stubEnv("GOOGLE_API_KEY", "");

    const embeddings = getLangChainEmbeddingModel();
    expect(embeddings).toBeInstanceOf(OpenAIEmbeddings);
    expect(embeddings.modelName).toBe("gemini-embedding-001");
    expect(embeddings.dimensions).toBe(768);
  });

  it("falls back to GOOGLE_API_KEY when GEMINI_API_KEY is unset", () => {
    vi.stubEnv("AI_PROVIDER", "gemini");
    vi.stubEnv("EMBEDDING_PROVIDER", "gemini");
    vi.stubEnv("EMBEDDING_MODEL", "gemini-embedding-001");
    vi.stubEnv("EMBEDDING_DIMENSIONS", "1536");
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("GOOGLE_API_KEY", "test-google-key");

    const embeddings = getLangChainEmbeddingModel();
    expect(embeddings).toBeInstanceOf(OpenAIEmbeddings);
    expect(embeddings.dimensions).toBe(1536);
  });
});
