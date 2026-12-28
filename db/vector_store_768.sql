-- ============================================================
-- Dedicated 768-Dimension Vector Store Template (pgvector)
-- ============================================================
-- Use this template when configuring a dedicated 768-dimension vector
-- database (e.g., GEMINI_VECTOR_DATABASE_URL for gemini-embedding-001
-- or local 768-dim embedding models) isolated from 1536-dim OpenAI vectors.

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.langchain_chunks (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    text text NOT NULL,
    embedding vector(768),
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS langchain_chunks_hnsw_idx
    ON public.langchain_chunks USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS langchain_chunks_metadata_gin_idx
    ON public.langchain_chunks USING gin (metadata);
