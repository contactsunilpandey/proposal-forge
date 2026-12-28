import type { Document } from "@langchain/core/documents";

// export interface RetrievalOptions {
//   /**
//    * Number of documents/chunks to retrieve.
//    */
//   k?: number;

//   /**
//    * Optional proposal scope.
//    * Used when retrieving RFP/proposal-specific content.
//    */
//   proposalId?: string;

//   /**
//    * Optional document scope.
//    */
//   documentId?: string;

//   /**
//    * Optional document type.
//    *
//    * Examples:
//    * - company_kb
//    * - historical_proposal
//    * - rfp
//    */
//   docType?: string;

//   /**
//    * Additional LangChain metadata filters.
//    */
//   metadata?: Record<string, unknown>;
// }

export interface RetrievalResult {
  documents: Document[];
  query: string;
}

export interface RetrievalOptions {
  k?: number;
  /** Number of vector candidates considered before reranking. */
  candidateK?: number;
  reranker?: "none" | "lexical";
  proposalId?: string;
  documentId?: string;
  docType?: string;
  ownerId?: string;
}
