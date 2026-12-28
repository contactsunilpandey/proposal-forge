import { Document } from "@langchain/core/documents";
import { describe, expect, it } from "vitest";
import { LexicalOverlapReranker, configuredReranker } from "./reranker";

describe("retrieval reranker", () => {
  it("moves stronger lexical matches first and preserves stable ties", async () => {
    const documents = [
      new Document({ pageContent: "General delivery overview" }),
      new Document({ pageContent: "Offline work order synchronization and conflict handling" }),
      new Document({ pageContent: "Commercial overview" }),
    ];
    const result = await new LexicalOverlapReranker().rerank("offline synchronization conflict", documents, 2);
    expect(result.map(document => document.pageContent)).toEqual([
      "Offline work order synchronization and conflict handling",
      "General delivery overview",
    ]);
  });

  it("is disabled by default and rejects unknown modes", () => {
    expect(configuredReranker("none")).toBeUndefined();
    expect(() => configuredReranker("remote-magic")).toThrow("Unsupported RETRIEVAL_RERANKER");
  });
});
