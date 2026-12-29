// src/lib/ingestion/services/txt-ingestion.service.ts

import { randomUUID } from "crypto";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";

import type { IngestionInput } from "./document-ingestion.service";

import type {
  ParsedDocument,
  TextBlock,
} from "../types/document-model";

export class TxtIngestionService {
  private static readonly MAX_FILE_SIZE =
    50 * 1024 * 1024; // 50MB

  async ingest(
    input: IngestionInput & {
      documentId: string;
    }
  ): Promise<ParsedDocument> {
    try {
      this.validateInput(input);

      const rawText =
        input.buffer.toString("utf-8");

      if (!rawText?.trim()) {
        throw new Error(
          "TXT ingestion failed: extracted text is empty"
        );
      }

      const sections =
        this.extractSections(rawText);

      const sectionsToProcess =
        sections.length > 0
          ? sections
          : [
              {
                title: "Document",
                content: rawText,
              },
            ];

      const splitter =
        new RecursiveCharacterTextSplitter({
          chunkSize: 1500,
          chunkOverlap: 300,
          separators: [
            "\n\n",
            "\n",
            ". ",
            " ",
            "",
          ],
        });

      const textBlocks: TextBlock[] = [];

      let order = 0;

      for (const section of sectionsToProcess) {
        if (!section.content.trim()) {
          continue;
        }

        const chunks = (
          await splitter.splitText(
            section.content
          )
        )
          .filter(
            (chunk) =>
              chunk.trim().length > 50
          )
          .filter(
            (chunk, index, arr) =>
              arr.indexOf(chunk) === index
          );

        for (
          let chunkIndex = 0;
          chunkIndex < chunks.length;
          chunkIndex++
        ) {
          const chunk =
            chunks[chunkIndex];

          textBlocks.push({
            id: randomUUID(),
            type: "paragraph",
            text: chunk,
            order: order++,
            metadata: {
              sectionTitle:
                section.title,
              chunkIndex,
              chunkLength:
                chunk.length,
              sourceFile:
                input.filename,
            },
          });
        }
      }

      if (
        textBlocks.length === 0
      ) {
        throw new Error(
          "TXT ingestion produced no valid chunks"
        );
      }

      return {
        metadata: {
          documentId:
            input.documentId,
          filename:
            input.filename,
          mimeType:
            input.mimeType ??
            "text/plain",
          sizeBytes:
            input.buffer.length,
          documentType: "txt",
          docType:
            input.docType,
          proposalId:
            input.proposalId ?? null,
          createdAt:
            new Date().toISOString(),
        },

        sections: [],

        textBlocks,

        tables: [],

        figures: [],

        rawText,
      };
    } catch (error) {
      console.error(
        `TXT ingestion failed for file ${input.filename}`,
        error
      );

      throw new Error(
        error instanceof Error
          ? error.message
          : "Unknown TXT ingestion error"
      );
    }
  }

  private validateInput(
    input: IngestionInput
  ): void {
    if (!input.buffer) {
      throw new Error(
        "TXT ingestion failed: buffer is missing"
      );
    }

    if (input.buffer.length === 0) {
      throw new Error(
        "TXT ingestion failed: file is empty"
      );
    }

    if (
      input.buffer.length >
      TxtIngestionService.MAX_FILE_SIZE
    ) {
      throw new Error(
        `TXT ingestion failed: file exceeds ${
          TxtIngestionService.MAX_FILE_SIZE /
          (1024 * 1024)
        } MB limit`
      );
    }
  }

  private extractSections(
    text: string
  ): Array<{
    title: string;
    content: string;
  }> {
    const lines =
      text.split(/\r?\n/);

    const sections: Array<{
      title: string;
      content: string;
    }> = [];

    let currentTitle =
      "Introduction";

    let currentContent: string[] =
      [];

    for (const line of lines) {
      const trimmed =
        line.trim();

      if (
        this.isHeading(trimmed)
      ) {
        if (
          currentContent.length > 0
        ) {
          sections.push({
            title: currentTitle,
            content:
              currentContent.join(
                "\n"
              ),
          });
        }

        currentTitle =
          trimmed.replace(/^#{1,6}\s+/, "");

        currentContent = [];
      } else {
        currentContent.push(line);
      }
    }

    if (
      currentContent.length > 0
    ) {
      sections.push({
        title: currentTitle,
        content:
          currentContent.join("\n"),
      });
    }

    return sections.filter(
      (section) =>
        section.content.trim()
          .length > 0
    );
  }

  private isHeading(
    text: string
  ): boolean {
    if (!text) {
      return false;
    }

    const headingPatterns = [
      /^#{1,6}\s+.+$/,            // # Markdown heading
      /^\d+(\.\d+)*\s+.+$/,       // 1 Scope, 1.2 Assumptions
      /^section\s+\d+/i,          // Section 3
      /^[A-Z][A-Z\s\d\-:&()]{3,}$/ // EXECUTIVE SUMMARY
    ];

    return headingPatterns.some(
      (pattern) =>
        pattern.test(text)
    );
  }
}