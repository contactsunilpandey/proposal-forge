// src/lib/ingestion/services/xlsx-ingestion.service.ts

import { randomUUID } from "crypto";

import type { IngestionInput } from "./document-ingestion.service";
import type {
  ParsedDocument,
  TextBlock,
} from "../types/document-model";

import { parseXlsx } from "../parsers/xlsx-parser";

export class XlsxIngestionService {
  async ingest(
    input: IngestionInput & {
      documentId: string;
    }
  ): Promise<ParsedDocument> {
    const parsed = parseXlsx(input.buffer);

    let textBlockOrder = 0;

    const textBlocks: TextBlock[] =
      parsed.tables.flatMap((table) => {
        const sheetName =
          table.sheetName ??
          String(table.metadata?.sheetName ?? "");

        const sheetOrder =
          table.sheetOrder ??
          Number(table.metadata?.sheetOrder ?? 0);

        return table.rows.map((row, rowIndex) => ({
          id: randomUUID(),

          type: "paragraph" as const,

          text: row.join(" | "),

          order: textBlockOrder++,

          metadata: {
            tableId: table.id,
            tableTitle: table.title,
            tableOrder: table.order,
            tableRange: table.range,
            sheetName,
            sheetOrder,
            rowIndex,
            headers: table.headers,
          },
        }));
      });

    return {
      metadata: {
        documentId: input.documentId,
        filename: input.filename,
        mimeType: input.mimeType,
        sizeBytes: input.buffer.length,
        documentType: "xlsx",
        docType: input.docType,
        proposalId: input.proposalId ?? null,
        createdAt: new Date().toISOString(),
      },

      sections: [],

      textBlocks,

      tables: parsed.tables,

      figures: [],

      sheets: parsed.sheets,

      rawText: parsed.rawText,
    };
  }
}