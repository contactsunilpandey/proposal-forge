// src/lib/ingestion/chunking/document-chunker.ts

import {
  randomUUID,
} from "crypto";

import type {
  ParsedDocument,
  TextBlock,
} from "../types/document-model";

export interface DocumentChunk {
  id: string;

  content: string;

  chunkIndex: number;

  documentId: string;

  sectionId?: string;

  sectionTitle?: string;

  pageNumber?: number;

  metadata: Record<string, unknown>;
}

export interface ChunkOptions {
  maxCharacters?: number;

  overlapCharacters?: number;
}

export function createDocumentChunks(
  document: ParsedDocument,
  options: ChunkOptions = {}
): DocumentChunk[] {
  const maxCharacters =
    options.maxCharacters ?? 1000;

  const overlapCharacters =
    options.overlapCharacters ?? 200;

  const chunks: DocumentChunk[] = [];

  let chunkIndex = 0;

  const sectionMap =
    new Map(
      document.sections.map(
        (section) => [
          section.id,
          section,
        ]
      )
    );

  for (
    const block of document.textBlocks
  ) {
    const section =
      block.sectionId
        ? sectionMap.get(
          block.sectionId
        )
        : undefined;

    const pieces =
      splitText(
        block.text,
        maxCharacters,
        overlapCharacters
      );

    for (const piece of pieces) {
      const chunkId = randomUUID();

      chunks.push({
        id: chunkId,

        content: piece,

        chunkIndex:

          chunkIndex++,

        documentId:
          document.metadata.documentId,

        sectionId:
          block.sectionId,

        sectionTitle:
          section?.title,

        pageNumber:
          block.pageNumber,

        metadata: {
          /*
           * Preserve XLSX table/sheet coordinates supplied by the ingestion
           * service. Canonical document fields below intentionally take
           * precedence over values from block metadata.
           */
          ...(block.metadata ?? {}),

          chunkId,

          documentId:
            document.metadata.documentId,

          fileName:
            document.metadata.filename,

          documentType:
            document.metadata.documentType,

          docType:
            document.metadata.docType ?? null,

          proposalId:
            document.metadata.proposalId ?? null,
          ownerId: document.metadata.ownerId,
          active: true,

          contentType:
            block.type,

          sectionId:
            block.sectionId ?? null,

          sectionTitle:
            section?.title ?? null,

          pageNumber:
            block.pageNumber ?? null,

          sourceBlockId:
            block.id,
        },
      });
    }
  }

  /*
   * Tables get a textual representation as well.
   * Structured table data remains in ParsedDocument.
   */

  for (
    const table of document.tables
  ) {
    const tableText =
      tableToText(table);

    if (!tableText.trim()) {
      continue;
    }

    const section =
      table.sectionId
        ? sectionMap.get(
          table.sectionId
        )
        : undefined;

    const pieces =
      splitText(
        tableText,
        maxCharacters,
        overlapCharacters
      );

    for (const piece of pieces) {
      chunks.push({
        id: randomUUID(),

        content: piece,

        chunkIndex:
          chunkIndex++,

        documentId:
          document.metadata.documentId,

        sectionId:
          table.sectionId,

        sectionTitle:
          section?.title,

        pageNumber:
          table.pageNumber,

        // metadata: {
        //   documentId:
        //     document.metadata.documentId,

        //   fileName:
        //     document.metadata.filename,

        //   documentType:
        //     document.metadata.documentType,

        //   docType:
        //     document.metadata.docType ?? null,

        //   proposalId:
        //     document.metadata.proposalId ?? null,

        //   contentType:
        //     "table",

        //   tableId:
        //     table.id,

        //   sectionId:
        //     table.sectionId ?? null,

        //   sectionTitle:
        //     section?.title ?? null,

        //   pageNumber:
        //     table.pageNumber ?? null,
        // },
        metadata: {
          documentId: document.metadata.documentId,
          fileName: document.metadata.filename,
          documentType: document.metadata.documentType,
          docType: document.metadata.docType ?? null,
          proposalId: document.metadata.proposalId ?? null,
          ownerId: document.metadata.ownerId,
          active: true,

          contentType: "table",

          tableId: table.id,
          tableTitle: table.title ?? null,
          tableOrder: table.order,
          tableRange: table.range ?? null,

          sheetName: table.sheetName ?? null,
          sheetOrder: table.sheetOrder ?? null,

          sectionId: table.sectionId ?? null,
          sectionTitle: section?.title ?? null,
          pageNumber: table.pageNumber ?? null,
        },
      });
    }
  }

  return chunks;
}

function splitText(
  text: string,
  maxCharacters: number,
  overlapCharacters: number
): string[] {
  const cleanText =
    text
      .replace(/\r\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

  if (!cleanText) {
    return [];
  }

  const result: string[] = [];

  let start = 0;

  while (start < cleanText.length) {
    let end =
      Math.min(
        start + maxCharacters,
        cleanText.length
      );

    if (
      end < cleanText.length
    ) {
      const newline =
        cleanText.lastIndexOf(
          "\n",
          end
        );

      const period =
        cleanText.lastIndexOf(
          ". ",
          end
        );

      const space =
        cleanText.lastIndexOf(
          " ",
          end
        );

      const bestBreak =
        Math.max(
          newline,
          period,
          space
        );

      if (
        bestBreak >
        start +
        maxCharacters / 2
      ) {
        end =
          bestBreak +
          (bestBreak === period
            ? 2
            : 1);
      }
    }

    const chunk =
      cleanText
        .slice(start, end)
        .trim();

    if (chunk) {
      result.push(chunk);
    }

    if (
      end >= cleanText.length
    ) {
      break;
    }

    start = Math.max(
      0,
      end - overlapCharacters
    );
  }

  return result;
}

// function tableToText(
//   table: ParsedDocument["tables"][number]
// ): string {
//   const lines: string[] = [];

//   if (table.title) {
//     lines.push(
//       `Table: ${table.title}`
//     );
//   }

//   if (table.headers.length) {
//     lines.push(
//       table.headers.join(" | ")
//     );
//   }

//   for (const row of table.rows) {
//     lines.push(
//       row.join(" | ")
//     );
//   }

//   return lines.join("\n");
// }

function tableToText(
  table: ParsedDocument["tables"][number]
): string {
  const lines: string[] = [];

  if (table.sheetName) {
    lines.push(`Sheet: ${table.sheetName}`);
  }

  if (table.title) {
    lines.push(`Table: ${table.title}`);
  }

  if (table.range) {
    lines.push(`Range: ${table.range}`);
  }

  if (table.headers.length) {
    lines.push(table.headers.join(" | "));
  }

  for (const row of table.rows) {
    lines.push(row.join(" | "));
  }

  return lines.join("\n");
}
