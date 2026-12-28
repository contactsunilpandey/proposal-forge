import type { Document } from "@langchain/core/documents";

export type RerankerMode = "none" | "lexical";

export interface Reranker {
  readonly id: string;
  rerank(query: string, documents: Document[], limit: number): Promise<Document[]>;
}

function terms(value: string): string[] {
  return (value.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(term => term.length > 1);
}

/** Deterministic, offline baseline. It is intentionally simple and benchmarkable. */
export class LexicalOverlapReranker implements Reranker {
  readonly id = "lexical-overlap-v1";

  async rerank(query: string, documents: Document[], limit: number): Promise<Document[]> {
    const queryTerms = new Set(terms(query));
    return documents
      .map((document, originalRank) => {
        const documentTerms = terms(document.pageContent);
        const unique = new Set(documentTerms);
        let overlap = 0;
        for (const term of queryTerms) if (unique.has(term)) overlap += 1;
        const coverage = queryTerms.size ? overlap / queryTerms.size : 0;
        const density = documentTerms.length ? overlap / documentTerms.length : 0;
        return { document, originalRank, score: coverage + density };
      })
      .sort((left, right) => right.score - left.score || left.originalRank - right.originalRank)
      .slice(0, limit)
      .map(result => result.document);
  }
}

export function configuredReranker(mode = process.env.RETRIEVAL_RERANKER || "none"): Reranker | undefined {
  if (mode === "none") return undefined;
  if (mode === "lexical") return new LexicalOverlapReranker();
  throw new Error(`Unsupported RETRIEVAL_RERANKER: ${mode}`);
}
