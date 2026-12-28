import type { Document } from "@langchain/core/documents";
import { beforeEach, expect, it, vi } from "vitest";

const { similaritySearch, assertVectorStoreCompatible } = vi.hoisted(() => ({
  similaritySearch: vi.fn<() => Promise<Document[]>>(async () => []),
  assertVectorStoreCompatible: vi.fn(async () => undefined),
}));
vi.mock("@/lib/vectorStoreLang", () => ({ vectorStore: { similaritySearch }, assertVectorStoreCompatible }));
import { retrieveBySections, retrieveDocuments } from "./retriever";

beforeEach(() => { similaritySearch.mockClear(); assertVectorStoreCompatible.mockClear(); });

it("isolates semantic retrieval by owner and excludes archived sources", async () => {
  await retrieveDocuments("delivery experience", { ownerId: "owner-a", docType: "historical_proposal", k: 3 });
  expect(similaritySearch).toHaveBeenCalledWith("delivery experience", 3, {
    active: true,
    ownerId: "owner-a",
    docType: "historical_proposal",
  });
});

it("isolates full-section retrieval by proposal owner", async () => {
  await retrieveBySections({ proposalId: "proposal-a", ownerId: "owner-a", docType: "client_rfp", sectionTitles: ["Scope"] });
  expect(similaritySearch).toHaveBeenCalledWith("Scope", 100, {
    proposalId: "proposal-a",
    sectionTitle: "Scope",
    active: true,
    ownerId: "owner-a",
    docType: "client_rfp",
  });
});

it("reranks a wider candidate set only after applying owner filters", async () => {
  similaritySearch.mockResolvedValueOnce([
    { pageContent: "general text", metadata: {} },
    { pageContent: "offline synchronization conflict", metadata: {} },
  ] as Document[]);
  const result = await retrieveDocuments("offline conflict", { ownerId: "owner-a", k: 1, candidateK: 8, reranker: "lexical" });
  expect(similaritySearch).toHaveBeenCalledWith("offline conflict", 8, { active: true, ownerId: "owner-a" });
  expect(result[0].pageContent).toBe("offline synchronization conflict");
});
