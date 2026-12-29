// src/lib/ingestion/services/document-ingestion.service.ts

import {
  randomUUID,
} from "crypto";

import type {
  ParsedDocument,
  DocumentType,
} from "../types/document-model";

import {
  DocxIngestionService,
} from "./docx-ingestion.service";

import {
  XlsxIngestionService,
} from "./xlsx-ingestion.service";

import {
  PdfIngestionService,
} from "./pdf-ingestion.service";

import { TxtIngestionService } from "./txt-ingestion.service";


export interface IngestionInput {
  buffer: Buffer;

  filename: string;

  mimeType?: string;

  documentId?: string;

  docType?: string;

  proposalId?: string | null;
}

export interface IngestionResult {
  success: boolean;

  document?: ParsedDocument;

  error?: string;
}

export class DocumentIngestionService {
  private readonly docx =
    new DocxIngestionService();

  private readonly xlsx =
    new XlsxIngestionService();

  private readonly pdf =
    new PdfIngestionService();

  private readonly txt =
    new TxtIngestionService();

  async ingest(
    input: IngestionInput
  ): Promise<IngestionResult> {
    try {
      const documentId =
        input.documentId ??
        randomUUID();

      const extension =
        this.getExtension(
          input.filename
        );

      let document: ParsedDocument;

      switch (extension) {
        case "docx":
          document =
            await this.docx.ingest({
              ...input,
              documentId,
            });
          break;

        case "xlsx":
        case "xls":
          document =
            await this.xlsx.ingest({
              ...input,
              documentId,
            });
          break;

        case "pdf":
          document =
            await this.pdf.ingest({
              ...input,
              documentId,
            });
          break;

        case "txt":
        case "md":
          document = await this.txt.ingest({
            ...input,
            documentId,
          });
          break;

        default:
          throw new Error(
            `Unsupported document type: .${extension}`
          );
      }

      return {
        success: true,
        document,
      };
    } catch (error) {
      console.error(
        "Document ingestion error:",
        error
      );

      return {
        success: false,

        error:
          error instanceof Error
            ? error.message
            : "Document ingestion failed",
      };
    }
  }

  private getExtension(
    filename: string
  ): DocumentType | "xls" | "md" {
    const extension =
      filename
        .toLowerCase()
        .split(".")
        .pop();

    if (
      extension !== "docx" &&
      extension !== "xlsx" &&
      extension !== "xls" &&
      extension !== "pdf" &&
      extension !== "txt" &&
      extension !== "md"
    ) {
      throw new Error(
        `Unsupported file extension: .${extension}`
      );
    }

    return extension as
      | DocumentType
      | "xls"
      | "md";
  }
}