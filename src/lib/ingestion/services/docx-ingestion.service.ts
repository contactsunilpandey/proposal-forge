// src/lib/ingestion/services/docx-ingestion.service.ts

import type {
  IngestionInput,
} from "./document-ingestion.service";

import type {
  ParsedDocument,
} from "../types/document-model";

import { parseDocx } from "../parsers/docx-parser";

export class DocxIngestionService {
  async ingest(
    input: IngestionInput & {
      documentId: string;
    }
  ): Promise<ParsedDocument> {
    const parsed =
      await parseDocx(input.buffer);

    return {
      metadata: {
        documentId: input.documentId,

        filename: input.filename,

        mimeType: input.mimeType,

        sizeBytes: input.buffer.length,

        documentType: "docx",

        docType: input.docType,

        proposalId:
          input.proposalId ?? null,

        createdAt:
          new Date().toISOString(),
      },

      sections: parsed.sections,

      textBlocks: parsed.textBlocks,

      tables: parsed.tables,

      figures: parsed.figures,

      rawText: parsed.rawText,
    };
  }
}