// src/lib/ingestion/services/pdf-ingestion.service.ts

import type {
  IngestionInput,
} from "./document-ingestion.service";

import type {
  ParsedDocument,
} from "../types/document-model";

import { parsePdf } from "../parsers/pdf-parser";

export class PdfIngestionService {
  async ingest(
    input: IngestionInput & {
      documentId: string;
    }
  ): Promise<ParsedDocument> {
    const parsed =
      await parsePdf(input.buffer);

    return {
      metadata: {
        documentId: input.documentId,

        filename: input.filename,

        mimeType: input.mimeType,

        sizeBytes: input.buffer.length,

        documentType: "pdf",

        docType: input.docType,

        proposalId:
          input.proposalId ?? null,

        createdAt:
          new Date().toISOString(),
      },

      sections: [],

      textBlocks:
        parsed.textBlocks,

      tables: [],

      figures:
        parsed.figures,

      rawText:
        parsed.rawText,
    };
  }
}