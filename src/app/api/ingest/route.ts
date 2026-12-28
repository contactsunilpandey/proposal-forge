// src/app/api/ingest/route.ts

import { randomUUID } from "crypto";
import { NextResponse } from "next/server";

import { createDocumentChunks } from "@/lib/ingestion/chunking/document-chunker";
import { mapChunksToLangChainDocuments } from "@/lib/ingestion/langchain/langchain-document.mapper";
import { DocumentIngestionService } from "@/lib/ingestion/services/document-ingestion.service";
import { storeOriginalFile } from "@/lib/ingestion/storage/original-file.storage";
import { validateUploadBatch } from "@/lib/ingestion/upload-validation";
import { knowledgeRepository } from "@/lib/knowledge/knowledge-repository";
import { addIngestionChunks } from "@/lib/vectorStoreLang";
import { authErrorResponse, requireProposalAccess, requireUser } from "@/lib/auth/session";

export const runtime = "nodejs";

const ingestionService = new DocumentIngestionService();

type IngestionStage =
  | "reading_file"
  | "storing_original"
  | "parsing"
  | "persisting_document"
  | "chunking"
  | "mapping_chunks"
  | "vectorizing"
  | "completed";

interface SuccessfulFileResult {
  documentId: string;
  name: string;
  mimeType: string;
  size: number;
  success: true;
  stage: "completed";
  path: string;
  statistics: {
    sections: number;
    textBlocks: number;
    tables: number;
    figures: number;
    sheets: number;
    chunks: number;
    vectors: number;
  };
}

interface FailedFileResult {
  documentId: string;
  name: string;
  mimeType: string;
  size: number;
  success: false;
  stage: IngestionStage;
  error: string;
}

type FileIngestionResult =
  | SuccessfulFileResult
  | FailedFileResult;

function getErrorMessage(
  error: unknown,
  fallback = "Document ingestion failed"
): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  if (typeof error === "string" && error.trim()) {
    return error;
  }

  return fallback;
}

function logIngestionError(
  file: File,
  documentId: string,
  stage: IngestionStage,
  error: unknown
): void {
  console.error("[ingest] File ingestion failed", {
    documentId,
    fileName: file.name,
    mimeType: file.type || "unknown",
    size: file.size,
    stage,
    error:
      error instanceof Error
        ? {
            name: error.name,
            message: error.message,
            stack: error.stack,
            cause: error.cause,
          }
        : error,
  });
}

export async function POST(req: Request) {
  const requestId = randomUUID();

  try {
    const user = await requireUser();
    const formData = await req.formData();

    const files = formData
      .getAll("files")
      .filter((value): value is File => value instanceof File);

    const docType = String(formData.get("docType") ?? "").trim();

    const proposalIdValue = formData.get("proposalId");
    const proposalId = proposalIdValue
      ? String(proposalIdValue).trim() || null
      : null;
    if (proposalId) await requireProposalAccess(proposalId);

    const batchValidation = validateUploadBatch(files);
    if (!batchValidation.ok) {
      console.warn("[ingest] Request rejected by upload validation", {
        requestId,
        docType,
        proposalId,
        code: batchValidation.code,
        fileName: batchValidation.fileName,
      });

      return NextResponse.json(
        {
          success: false,
          partialSuccess: false,
          requestId,
          code: batchValidation.code,
          error: batchValidation.error,
          files: [],
          docIds: [],
          summary: {
            total: 0,
            succeeded: 0,
            failed: 0,
          },
        },
        {
          status: batchValidation.status,
        },
      );
    }

    console.info("[ingest] Starting ingestion request", {
      requestId,
      docType,
      proposalId,
      fileCount: files.length,
      files: files.map((file) => ({
        name: file.name,
        mimeType: file.type || "unknown",
        size: file.size,
      })),
    });

    const results: FileIngestionResult[] = [];

    // Only IDs of fully successful files are added to this array.
    const docIds: string[] = [];

    for (const file of files) {
      const documentId = randomUUID();
      let currentStage: IngestionStage = "reading_file";

      console.info("[ingest] Processing file", {
        requestId,
        documentId,
        fileName: file.name,
        mimeType: file.type || "unknown",
        size: file.size,
        docType,
        proposalId,
      });

      try {
        currentStage = "reading_file";

        const buffer = Buffer.from(await file.arrayBuffer());

        console.info("[ingest] File loaded into memory", {
          requestId,
          documentId,
          fileName: file.name,
          bytes: buffer.length,
        });

        /*
         * 1. Preserve the original file.
         */
        currentStage = "storing_original";

        const storedFile = await storeOriginalFile(
          buffer,
          documentId,
          file.name
        );

        console.info("[ingest] Original file stored", {
          requestId,
          documentId,
          fileName: file.name,
          path: storedFile.path,
        });

        /*
         * 2. Parse and normalize the document.
         */
        currentStage = "parsing";

        const ingestionResult = await ingestionService.ingest({
          buffer,
          filename: file.name,
          mimeType: file.type,
          documentId,
          docType,
          proposalId,
        });

        if (
          !ingestionResult.success ||
          !ingestionResult.document
        ) {
          const errorMessage =
            ingestionResult.error ||
            "The document parser did not return a document";

          console.error("[ingest] Parsing failed", {
            requestId,
            documentId,
            fileName: file.name,
            mimeType: file.type || "unknown",
            size: file.size,
            docType,
            proposalId,
            stage: currentStage,
            error: errorMessage,
          });

          results.push({
            documentId,
            name: file.name,
            mimeType: file.type || "unknown",
            size: file.size,
            success: false,
            stage: currentStage,
            error: errorMessage,
          });

          continue;
        }

        const document = ingestionResult.document;
        document.metadata.ownerId = user.id;

        console.info("[ingest] Document parsed successfully", {
          requestId,
          documentId,
          fileName: file.name,
          sections: document.sections.length,
          textBlocks: document.textBlocks.length,
          tables: document.tables.length,
          figures: document.figures.length,
          sheets: document.sheets?.length ?? 0,
        });

        /*
         * Phase 2:
         * Persist the parsed document structure in PostgreSQL
         * before vectorization.
         */
        currentStage = "persisting_document";

        await knowledgeRepository.persistParsedDocument(document);

        console.info("[ingest] Parsed document persisted", {
          requestId,
          documentId,
          fileName: file.name,
        });

        document.sourceFilePath = storedFile.path;
        document.metadata.sourcePath = storedFile.path;

        /*
         * 3. Create structure-aware chunks.
         */
        currentStage = "chunking";

        const chunks = createDocumentChunks(document, {
          maxCharacters: 1000,
          overlapCharacters: 200,
        });

        console.info("[ingest] Document chunks created", {
          requestId,
          documentId,
          fileName: file.name,
          chunkCount: chunks.length,
        });

        /*
         * Phase 2:
         * Persist application knowledge chunks.
         *
         * These are not LangGraph checkpoints and are not
         * the LangChain vector table.
         */
        // await knowledgeRepository.persistChunks(chunks);

        /*
         * 4. Convert chunks to LangChain Documents.
         */
        currentStage = "mapping_chunks";

        const langChainDocuments =
          mapChunksToLangChainDocuments(chunks);

        console.info("[ingest] Chunks mapped to LangChain documents", {
          requestId,
          documentId,
          fileName: file.name,
          documentCount: langChainDocuments.length,
        });

        /*
         * 5. Generate embeddings and store them in pgvector.
         */
        currentStage = "vectorizing";

        const vectorIds = await addIngestionChunks(
          langChainDocuments
        );

        console.info("[ingest] Embeddings stored successfully", {
          requestId,
          documentId,
          fileName: file.name,
          vectorCount: vectorIds.length,
        });

        /*
         * Link application knowledge chunks to their corresponding
         * LangChain vector records when this Phase 2 step is enabled.
         */
        // await knowledgeRepository.linkVectorIds(
        //   chunks,
        //   vectorIds
        // );

        currentStage = "completed";

        /*
         * Add the ID only after every required ingestion step
         * has completed successfully.
         */
        docIds.push(documentId);

        results.push({
          documentId,
          name: file.name,
          mimeType: file.type || "unknown",
          size: file.size,
          success: true,
          stage: "completed",
          path: storedFile.path,
          statistics: {
            sections: document.sections.length,
            textBlocks: document.textBlocks.length,
            tables: document.tables.length,
            figures: document.figures.length,
            sheets: document.sheets?.length ?? 0,
            chunks: chunks.length,
            vectors: vectorIds.length,
          },
        });

        console.info("[ingest] File ingestion completed", {
          requestId,
          documentId,
          fileName: file.name,
        });
      } catch (error) {
        logIngestionError(
          file,
          documentId,
          currentStage,
          error
        );

        results.push({
          documentId,
          name: file.name,
          mimeType: file.type || "unknown",
          size: file.size,
          success: false,
          stage: currentStage,
          error: getErrorMessage(error),
        });
      }
    }

    const succeeded = results.filter(
      (result) => result.success
    ).length;

    const failed = results.length - succeeded;
    const success = failed === 0;
    const partialSuccess = succeeded > 0 && failed > 0;

    console.info("[ingest] Ingestion request completed", {
      requestId,
      docType,
      proposalId,
      total: results.length,
      succeeded,
      failed,
      success,
      partialSuccess,
      successfulDocumentIds: docIds,
      failedFiles: results
        .filter(
          (result): result is FailedFileResult =>
            !result.success
        )
        .map((result) => ({
          documentId: result.documentId,
          name: result.name,
          stage: result.stage,
          error: result.error,
        })),
    });

    return NextResponse.json({
      /*
       * success is true only when every submitted file succeeded.
       * Inspect partialSuccess and files for mixed outcomes.
       */
      success,
      partialSuccess,
      requestId,
      files: results,
      docIds,
      summary: {
        total: results.length,
        succeeded,
        failed,
      },
    });
  } catch (error) {
    const auth = authErrorResponse(error); if (auth) return auth;
    console.error("[ingest] Upload handler failed", {
      requestId,
      error:
        error instanceof Error
          ? {
              name: error.name,
              message: error.message,
              stack: error.stack,
              cause: error.cause,
            }
          : error,
    });

    return NextResponse.json(
      {
        success: false,
        partialSuccess: false,
        requestId,
        error: getErrorMessage(
          error,
          "Failed to ingest documents"
        ),
        files: [],
        docIds: [],
        summary: {
          total: 0,
          succeeded: 0,
          failed: 0,
        },
      },
      {
        status: 500,
      }
    );
  }
}
