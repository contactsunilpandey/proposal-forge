import { describe, expect, it } from "vitest";
import { createDocumentChunks } from "./document-chunker";
import type { ParsedDocument } from "../types/document-model";

describe("createDocumentChunks", () => {
  it("assigns a unique chunk id to every piece when a text block splits across multiple chunks", () => {
    const longParagraph = Array.from(
      { length: 30 },
      (_, i) => `Requirement REQ-${String(i + 1).padStart(2, "0")}: Provide resilient cloud order processing with automated failover.`
    ).join(" ");

    const doc: ParsedDocument = {
      metadata: {
        documentId: "doc-1",
        filename: "sample-rfp.md",
        mimeType: "text/markdown",
        sizeBytes: longParagraph.length,
        documentType: "txt",
        docType: "client_rfp",
        proposalId: "proposal-1",
        ownerId: "user-1",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      sections: [],
      textBlocks: [
        {
          id: "block-1",
          type: "paragraph",
          text: longParagraph,
          order: 0,
        },
      ],
      tables: [],
      figures: [],
      rawText: longParagraph,
    };

    const chunks = createDocumentChunks(doc, {
      maxCharacters: 1000,
      overlapCharacters: 200,
    });

    expect(chunks.length).toBeGreaterThan(1);

    const ids = chunks.map((chunk) => chunk.id);
    const metadataIds = chunks.map((chunk) => chunk.metadata.chunkId);
    expect(new Set(ids).size).toBe(chunks.length);
    expect(metadataIds).toEqual(ids);
  });
});
