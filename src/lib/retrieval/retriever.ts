//src/lib/retrieval/retrieval.ts
import type { Document } from "@langchain/core/documents";
import type { MetadataFilter } from "@langchain/pgvector";

import { vectorStore } from "@/lib/vectorStoreLang";
import { assertVectorStoreCompatible } from "@/lib/vectorStoreLang";
import type { RetrievalOptions } from "./types";
import { configuredReranker } from "./reranker";

export async function retrieveDocuments(
  query: string,
  options: RetrievalOptions = {}
): Promise<Document[]> {
  const normalizedQuery = query?.trim();

  if (!normalizedQuery) {
    return [];
  }

  const {
    k = 5,
    candidateK,
    reranker: rerankerMode,
    proposalId,
    documentId,
    docType,
    ownerId,
  } = options;
  const reranker = configuredReranker(rerankerMode);
  const retrievalLimit = reranker ? Math.max(k, candidateK ?? Math.max(20, k * 4)) : k;

  const filter: MetadataFilter = { active: true };

  if (proposalId) {
    filter.proposalId = proposalId;
  }

  if (documentId) {
    filter.documentId = documentId;
  }

  if (docType) {
    filter.docType = docType;
  }
  await assertVectorStoreCompatible();
  if (ownerId) filter.ownerId = ownerId;

  const candidates = await vectorStore.similaritySearch(
    normalizedQuery,
    retrievalLimit,
    filter
  );
  return reranker ? reranker.rerank(normalizedQuery, candidates, k) : candidates;
}


/**
 * Retrieves all chunks belonging to the specified RFP sections.
 *
 * This is used for coverage retrieval where we must not depend
 * only on semantic similarity.
 */
export interface CoverageRetrievalOptions {
  proposalId: string;
  ownerId?: string;
  documentId?: string;
  docType?: string;
  sectionTitles: string[];
}


/**
 * Retrieve RFP sections using LangChain PGVector metadata filtering.
 *
 * We use a deliberately high k because the purpose here is coverage,
 * not top-k semantic ranking.
 */
export async function retrieveBySections(
  options: CoverageRetrievalOptions
): Promise<Document[]> {
  const {
    proposalId,
    documentId,
    docType,
    sectionTitles,
    ownerId,
  } = options;

  if (!proposalId || sectionTitles.length === 0) {
    return [];
  }
  await assertVectorStoreCompatible();

  const results: Document[] = [];

  for (const sectionTitle of sectionTitles) {
    const filter: MetadataFilter = {
      proposalId,
      sectionTitle,
      active: true,
    };
    if (ownerId) filter.ownerId = ownerId;

    if (documentId) {
      filter.documentId = documentId;
    }

    if (docType) {
      filter.docType = docType;
    }

    /**
     * The query is only required because PGVectorStore's
     * similaritySearch API requires one.
     *
     * Metadata filtering is what defines the coverage scope.
     */
    const sectionDocuments =
      await vectorStore.similaritySearch(
        sectionTitle,
        100,
        filter
      );

    results.push(...sectionDocuments);
  }

  /**
   * Deduplicate using chunkId where available.
   */
  const uniqueDocuments = new Map<string, Document>();

  for (const document of results) {
    const chunkId = document.metadata?.chunkId;

    const key =
      typeof chunkId === "string"
        ? chunkId
        : `${document.metadata?.documentId ?? ""}:${document.metadata?.chunkIndex ?? ""}`;

    if (!uniqueDocuments.has(key)) {
      uniqueDocuments.set(key, document);
    }
  }

  /**
   * Preserve original document order.
   * chunkIndex is supplied by Phase 1 ingestion.
   */
  return Array.from(uniqueDocuments.values()).sort(
    (a, b) => {
      const aIndex =
        typeof a.metadata?.chunkIndex === "number"
          ? a.metadata.chunkIndex
          : Number.MAX_SAFE_INTEGER;

      const bIndex =
        typeof b.metadata?.chunkIndex === "number"
          ? b.metadata.chunkIndex
          : Number.MAX_SAFE_INTEGER;

      return aIndex - bIndex;
    }
  );
}

const COVERAGE_DISCOVERY_QUERIES = [
  "business objectives scope functional and non-functional requirements",
  "integrations interfaces information documents security service levels",
  "milestones acceptance deliverables data migration service management",
  "constraints dependencies assumptions evaluation criteria commercials",
] as const;

export function extractDiscoveredSectionTitles(documents: Document[]): string[] {
  const titles = new Set<string>();
  for (const document of documents) {
    const title = document.metadata?.sectionTitle;
    if (typeof title === "string" && title.trim()) titles.add(title.trim());
  }
  return [...titles];
}

/** Discover actual source headings first, then retrieve every chunk in those headings. */
export async function retrieveDynamicCoverage(
  options: Omit<CoverageRetrievalOptions, "sectionTitles">
): Promise<{ documents: Document[]; sectionTitles: string[] }> {
  const candidates = (
    await Promise.all(
      COVERAGE_DISCOVERY_QUERIES.map((query) =>
        retrieveDocuments(query, { ...options, k: 40 })
      )
    )
  ).flat();

  const sectionTitles = extractDiscoveredSectionTitles(candidates);
  if (sectionTitles.length === 0) {
    return { documents: candidates, sectionTitles: [] };
  }

  return {
    documents: await retrieveBySections({ ...options, sectionTitles }),
    sectionTitles,
  };
}
