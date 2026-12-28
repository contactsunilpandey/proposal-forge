//src/lib/retrieval/context-builder.ts
import type { Document } from "@langchain/core/documents";

export interface ContextBuilderOptions {
  maxCharacters?: number;
}

export function buildRagContext(
  documents: Document[],
  options: ContextBuilderOptions = {}
): string {
  const maxCharacters =
    options.maxCharacters ?? 30000;

  const sections: string[] = [];
  let currentLength = 0;

  for (const [index, document] of documents.entries()) {
    const metadata = document.metadata ?? {};

    const block = [
      `--- SOURCE ${index + 1} ---`,
      `Document: ${metadata.fileName ?? "Unknown"}`,
      `Document Type: ${metadata.docType ?? "Unknown"}`,
      `Section: ${metadata.sectionTitle ?? "Unknown"}`,
      `Content Type: ${metadata.contentType ?? "Unknown"}`,
      `Chunk Index: ${metadata.chunkIndex ?? "Unknown"}`,
      "",
      document.pageContent,
    ].join("\n");

    if (
      currentLength + block.length >
      maxCharacters
    ) {
      break;
    }

    sections.push(block);
    currentLength += block.length;
  }

  return sections.join("\n\n");
}