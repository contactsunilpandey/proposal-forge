// src/lib/ingestion/langchain/langchain-document.mapper.ts

import {
  Document,
} from "@langchain/core/documents";

import type {
  DocumentChunk,
} from "../chunking/document-chunker";

export function mapChunksToLangChainDocuments(
  chunks: DocumentChunk[]
): Document[] {
  return chunks.map(
    (chunk) =>
      new Document({
        id: chunk.id,

        pageContent:
          chunk.content,

        metadata: {
          ...chunk.metadata,

          chunkId:
            chunk.id,

          chunkIndex:
            chunk.chunkIndex,

          sectionTitle:
            chunk.sectionTitle ??
            null,
        },
      })
  );
}