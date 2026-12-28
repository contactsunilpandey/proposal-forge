// src/lib/ingestion/types/document-model.ts

export type DocumentType = "docx" | "xlsx" | "pdf"| "txt";;

export type ContentElementType =
  | "heading"
  | "paragraph"
  | "table"
  | "image"
  | "figure"
  | "chart"
  | "caption"
  | "sheet"
  | "page";

export interface DocumentMetadata {
  documentId: string;
  filename: string;
  mimeType?: string;
  sizeBytes?: number;

  documentType: DocumentType;

  docType?: string;
  proposalId?: string | null;
  ownerId?: string;

  createdAt: string;

  sourcePath?: string;
}

export interface TextBlock {
  id: string;

  type: "heading" | "paragraph" | "caption";

  text: string;

  order: number;

  sectionId?: string;

  pageNumber?: number;

  metadata?: Record<string, unknown>;
}

export interface DocumentSection {
  id: string;

  title: string;

  level: number;

  order: number;

  parentSectionId?: string;

  textBlockIds: string[];
}

// export interface DocumentTable {
//   id: string;

//   title?: string;

//   order: number;

//   sectionId?: string;

//   pageNumber?: number;

//   headers: string[];

//   rows: string[][];

//   metadata?: Record<string, unknown>;
// }

export interface DocumentTable {
  id: string;
  title?: string;
  order: number;

  sectionId?: string;
  pageNumber?: number;

  headers: string[];
  rows: string[][];

  range?: string;
  sheetName?: string;
  sheetOrder?: number;

  metadata?: Record<string, unknown>;
}

export interface DocumentFigure {
  id: string;

  type:
    | "image"
    | "architecture_diagram"
    | "gantt_chart"
    | "chart"
    | "figure"
    | "screenshot"
    | "other";

  order: number;

  sectionId?: string;

  pageNumber?: number;

  caption?: string;

  fileName?: string;

  storagePath?: string;

  metadata?: Record<string, unknown>;
}

export interface SpreadsheetSheet {
  name: string;

  order: number;

  headers: string[];

  rows: string[][];

  range?: string;

  metadata?: Record<string, unknown>;
}

export interface ParsedDocument {
  metadata: DocumentMetadata;

  sections: DocumentSection[];

  textBlocks: TextBlock[];

  tables: DocumentTable[];

  figures: DocumentFigure[];

  sheets?: SpreadsheetSheet[];

  rawText?: string;

  sourceFilePath?: string;
}
