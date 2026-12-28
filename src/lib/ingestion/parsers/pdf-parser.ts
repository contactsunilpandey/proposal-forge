import { randomUUID } from "crypto";
import { getData } from "pdf-parse/worker";
import { PDFParse } from "pdf-parse";



import type {
  TextBlock,
} from "../types/document-model";


PDFParse.setWorker(getData());

export interface ParsedPdfContent {
  textBlocks: TextBlock[];
  figures: [];
  rawText: string;
  pageCount?: number;
}

export async function parsePdf(
  buffer: Buffer
): Promise<ParsedPdfContent> {
  if (!buffer || buffer.length === 0) {
    throw new Error(
      "PDF parser received an empty buffer."
    );
  }

  const parser = new PDFParse({
    data: new Uint8Array(buffer),
  });

  try {
    const pdfData =
      await parser.getText();

    const rawText =
      pdfData.text ?? "";

    const textBlocks: TextBlock[] = [];

    /*
     * Keep page-level information when
     * available.
     */
    const pages =
      (pdfData as any).pages;

    if (Array.isArray(pages)) {
      pages.forEach(
        (
          page: any,
          pageIndex: number
        ) => {
          const pageText =
            typeof page === "string"
              ? page
              : page?.text ?? "";

          if (!pageText.trim()) {
            return;
          }

          textBlocks.push({
            id: randomUUID(),

            type: "paragraph",

            text:
              pageText.trim(),

            order:
              pageIndex,

            pageNumber:
              pageIndex + 1,

            metadata: {
              source: "pdf",
              pageNumber:
                pageIndex + 1,
            },
          });
        }
      );
    }

    /*
     * Fallback when PDFParse does not
     * return page objects.
     */
    if (
      textBlocks.length === 0 &&
      rawText.trim()
    ) {
      textBlocks.push({
        id: randomUUID(),

        type: "paragraph",

        text:
          rawText.trim(),

        order: 0,

        pageNumber: 1,

        metadata: {
          source: "pdf",
          pageNumber: 1,
        },
      });
    }

    return {
      textBlocks,
      figures: [],
      rawText,
      pageCount:
        Array.isArray(pages)
          ? pages.length
          : undefined,
    };
  } finally {
    await parser.destroy();
  }
}