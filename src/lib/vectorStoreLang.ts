// src/lib/vectorStoreLang.ts

import { PGVectorStore } from "@langchain/pgvector";
import { Document } from "@langchain/core/documents";
import pg from "pg";
import { getLangChainEmbeddingModel } from "./embeddings";
import { randomUUID } from "crypto";
import { activeEmbeddingProfile, type EmbeddingIndexProfile } from "./ai/embedding-profiles";
import { runtimeVectorDatabaseUrl } from "./ai/runtime-selection";
import { enforceConfiguredGuardrails } from "./ai/guardrails";

const pool = new pg.Pool({
  connectionString: runtimeVectorDatabaseUrl(),
});


// Configure LangChain natively (No flat column mappings required)
const stores = new Map<string, PGVectorStore>();

export function getVectorStore(profile: EmbeddingIndexProfile = activeEmbeddingProfile()): PGVectorStore {
  const existing = stores.get(profile.id);
  if (existing) return existing;
  const store = new PGVectorStore(getLangChainEmbeddingModel(profile), {
  pool: pool,
  tableName: profile.tableName,
  columns: {
    idColumnName: "id",               // UUID primary key
    vectorColumnName: "embedding",    // vector(1536), matching EMBEDDING_DIMENSIONS
    contentColumnName: "text",        // Matches 'text' in your SQL table
    metadataColumnName: "metadata",  // Matches 'metadata' in your SQL table
  },
  });
  stores.set(profile.id, store);
  return store;
}

export const vectorStore = getVectorStore();

const compatibilityChecks = new Map<string, Promise<void>>();
export function assertVectorStoreCompatible(profile: EmbeddingIndexProfile = activeEmbeddingProfile()): Promise<void> {
  const existing = compatibilityChecks.get(profile.id);
  if (existing) return existing;
  const check = (async () => {
    const expected = profile.dimensions;
    const result = await pool.query(`SELECT format_type(a.atttypid,a.atttypmod) AS vector_type FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=$1 AND a.attname='embedding' AND NOT a.attisdropped`, [profile.tableName]);
    const actual = result.rows[0]?.vector_type;
    if (actual !== `vector(${expected})`) throw new Error(`Embedding profile ${profile.id} requires vector(${expected}), but ${profile.tableName}.embedding is ${actual || 'missing'}. Initialize this index and ingest its documents before selecting it.`);
  })().catch(error => { compatibilityChecks.delete(profile.id); throw error; });
  compatibilityChecks.set(profile.id, check);
  return check;
}

/** Explicit provisioning keeps schema mutation out of ordinary retrieval. */
export async function initializeEmbeddingIndex(profile: EmbeddingIndexProfile): Promise<void> {
  const table = profile.tableName;
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(table)) throw new Error("Unsafe embedding index table name.");
  await pool.query("CREATE EXTENSION IF NOT EXISTS vector");
  await pool.query(`CREATE TABLE IF NOT EXISTS "${table}" (id uuid PRIMARY KEY, text text NOT NULL, metadata jsonb NOT NULL DEFAULT '{}'::jsonb, embedding vector(${profile.dimensions}) NOT NULL)`);
  const indexName = `${table.slice(0, 48)}_embedding_hnsw`;
  await pool.query(`CREATE INDEX IF NOT EXISTS "${indexName}" ON "${table}" USING hnsw (embedding vector_cosine_ops)`);
  await assertVectorStoreCompatible(profile);
}


export async function addIngestionChunks(
  documents: Document[],
  profile: EmbeddingIndexProfile = activeEmbeddingProfile()
): Promise<string[]> {
  if (!documents.length) {
    return [];
  }
  await enforceConfiguredGuardrails("ingest", documents.map(document => document.pageContent).join("\n"));
  await assertVectorStoreCompatible(profile);

  const ids =
    documents.map(
      (document) =>
        document.id ??
        randomUUID()
    );

  await getVectorStore(profile).addDocuments(
    documents.map(document => new Document({
      pageContent: document.pageContent,
      id: document.id,
      metadata: { ...document.metadata, embeddingProfileId: profile.id },
    })),
    {
      ids,
    }
  );

  return ids;
}
