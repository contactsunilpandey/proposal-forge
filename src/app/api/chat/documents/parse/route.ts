// src/app/api/chat/documents/parse/route.ts

import {
  NextResponse,
} from "next/server";

import {
  randomUUID,
} from "crypto";

import {
  DocumentIngestionService,
} from "@/lib/ingestion/services/document-ingestion.service";

import {
  createDocumentChunks,
} from "@/lib/ingestion/chunking/document-chunker";
import { authErrorResponse, requireUser } from "@/lib/auth/session";
import { validateUploadedFile } from "@/lib/ingestion/upload-validation";

export const runtime = "nodejs";

const ingestionService =
  new DocumentIngestionService();

export async function POST(
  req: Request
) {
  try {
    await requireUser();
    const formData =
      await req.formData();

    const file =
      formData.get(
        "document"
      ) as File | null;

    if (!file) {
      return NextResponse.json(
        {
          success: false,
          error:
            "No document file provided.",
        },
        {
          status: 400,
        }
      );
    }

    const validation = validateUploadedFile(file);
    if (!validation.ok) {
      return NextResponse.json(
        {
          success: false,
          code: validation.code,
          error: validation.error,
        },
        {
          status: validation.status,
        },
      );
    }

    const documentId =
      randomUUID();

    const buffer =
      Buffer.from(
        await file.arrayBuffer()
      );

    const result =
      await ingestionService.ingest({
        buffer,

        filename:
          file.name,

        mimeType:
          file.type,

        documentId,
      });

    if (
      !result.success ||
      !result.document
    ) {
      return NextResponse.json(
        {
          success: false,

          error:
            result.error ??
            "Document processing failed",
        },
        {
          status: 500,
        }
      );
    }

    const chunks =
      createDocumentChunks(
        result.document
      );

    return NextResponse.json({
      success: true,

      fileInfo: {
        filename:
          file.name,

        sizeBytes:
          file.size,

        mimeType:
          file.type,
      },

      metadata: {
        documentId,

        documentType:
          result.document
            .metadata
            .documentType,

        sections:
          result.document.sections.length,

        textBlocks:
          result.document.textBlocks.length,

        tables:
          result.document.tables.length,

        figures:
          result.document.figures.length,

        sheets:
          result.document.sheets?.length ??
          0,

        totalCharacters:
          result.document.rawText
            ?.length ?? 0,

        totalChunks:
          chunks.length,
      },

      document:
        result.document,

      chunks,
    });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;
    console.error(
      "Document parsing error:",
      error
    );

    return NextResponse.json(
      {
        success: false,

        error:
          error instanceof Error
            ? error.message
            : "Failed to process document",
      },
      {
        status: 500,
      }
    );
  }
}
