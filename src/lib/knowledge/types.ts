//src/lib/knowledge/types.ts

import type {
  ParsedDocument,
  DocumentTable,
  DocumentFigure,
} from "@/lib/ingestion/types/document-model";

import type {
  DocumentChunk,
} from "@/lib/ingestion/chunking/document-chunker";

export interface PersistedDocument {
  documentId: string;
  tableIds: Map<string, string>;
  figureIds: Map<string, string>;
}

export interface KnowledgeRepository {
  persistParsedDocument(
    document: ParsedDocument
  ): Promise<PersistedDocument>;

  persistChunks(
    chunks: DocumentChunk[]
  ): Promise<void>;

  linkVectorIds(
    chunks: DocumentChunk[],
    vectorIds: string[]
  ): Promise<void>;

  deleteDocument(
    documentId: string
  ): Promise<void>;
}