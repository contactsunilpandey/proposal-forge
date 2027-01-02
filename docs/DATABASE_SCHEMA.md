# Database Schema & Migration Reference

**ProposalForge** uses PostgreSQL 16+ with the `pgvector` extension for all relational state, LangGraph workflow checkpoints, durable background jobs, deterministic commercial tables, LLM cost telemetry, and vector search.

---

## 1. Entity-Relationship Overview

```mermaid
erDiagram
    app_users ||--o{ app_sessions : "has"
    app_users ||--o{ password_reset_tokens : "requests"
    app_users ||--o{ threads : "owns"
    app_users ||--o{ proposal_access : "assigned"
    threads ||--o{ proposal_access : "shared via"
    app_users ||--o{ documents : "owns"
    documents ||--o{ document_sections : "contains"
    documents ||--o{ document_content_elements : "contains"
    documents ||--o{ document_tables : "contains"
    documents ||--o{ document_figures : "contains"
    documents ||--o{ excel_workbooks : "parses into"
    excel_workbooks ||--o{ excel_sheets : "contains"
    excel_sheets ||--o{ excel_tables : "contains"
    documents ||--o{ document_chunks : "chunks"
    threads ||--o{ checkpoints : "persists state"
    threads ||--o{ workflow_jobs : "executes"
    workflow_workers ||--o{ workflow_jobs : "leases"
    threads ||--o{ proposal_requirements : "tracks"
    threads ||--o{ proposal_quality_findings : "evaluates"
    threads ||--o{ proposal_claim_review_events : "audits"
    threads ||--o{ llm_usage_events : "records cost"
```

---

## 2. Ordered SQL Migrations (`db/migrations/`)

Run all migrations in numeric order with `npm run db:migrate` (or `psql "$DATABASE_URL" -f db/migrations/<file>`):

| Order | Migration File | Purpose |
| --- | --- | --- |
| `001` | `db/migrations/001_base_schema.sql` | Enables `vector` & `pgcrypto`; creates LangGraph checkpoint tables, `threads`, `document_chunks`, and `langchain_chunks` (+ HNSW cosine indexes). |
| `002` | `db/migrations/002_knowledge_model.sql` | Structured document model (`documents`, `document_sections`, `document_content_elements`, `document_tables`, `document_figures`) and multi-table Excel commercial model (`excel_workbooks`, `excel_sheets`, `excel_tables`). |
| `003` | `db/migrations/003_account_isolation.sql` | Creates `app_users` and `app_sessions`; adds `owner_id` and `ai_profile` isolation columns to `threads`, `documents`, and `document_chunks`. |
| `004` | `db/migrations/004_account_collaboration.sql` | Creates `proposal_access` for per-proposal `viewer`, `editor`, and `manager` sharing. |
| `005` | `db/migrations/005_password_recovery.sql` | Creates `password_reset_tokens` for secure password recovery flows. |
| `006` | `db/migrations/006_document_archive.sql` | Adds `archived_at` to `documents` for reversible archiving (excluded from RAG retrieval while remaining auditable). |
| `007` | `db/migrations/007_evidence_quality.sql` | Creates `proposal_requirements`, `proposal_evidence_versions`, `proposal_requirement_section_map`, and `proposal_quality_findings`. |
| `008` | `db/migrations/008_claim_review.sql` | Creates `proposal_claim_review_events` for Release 3 semantic claim verification audit history. |
| `009` | `db/migrations/009_durable_execution.sql` | Creates `workflow_workers`, `workflow_jobs`, `workflow_audit_events`, and `workflow_execution_settings` for leased background execution. |
| `010` | `db/migrations/010_observability.sql` | Creates `llm_usage_events` (idempotent per-call token/USD ledger) and the `llm_workflow_usage_summary` rollup view. |

---

## 3. Table-by-Table Reference

### 3.1 Authentication, Accounts & Collaboration
| Table | Migration | Purpose & Key Notes |
| --- | --- | --- |
| `app_users` | `003` | Accounts with role (`admin`, `manager`, `author`), scrypt password hash, active/disabled status. |
| `app_sessions` | `003` | Server-side session records backing signed HTTP-only cookies. |
| `proposal_access` | `004` | Per-proposal collaborator grants (`viewer`, `editor`, `manager`) linking `threads` and `app_users`. |
| `password_reset_tokens` | `005` | Time-limited, hashed password recovery tokens. |

### 3.2 Source Knowledge & Deterministic Commercials
| Table | Migration | Purpose & Key Notes |
| --- | --- | --- |
| `documents` | `002`, `003`, `006` | Uploaded source registry (`document_type`, `source_type`, `owner_id`, `archived_at`, `metadata`). |
| `document_sections`, `document_content_elements`, `document_tables`, `document_figures` | `002` | Normalized structural parse tree for PDF, DOCX, and text documents with page/paragraph provenance. |
| `excel_workbooks`, `excel_sheets`, `excel_tables` | `002` | Multi-table spreadsheet storage backing deterministic commercial extraction and reconciliation (`src/lib/costing/`). |
| `document_chunks`, `langchain_chunks` | `001`, `002`, `003` | Chunk text, JSONB provenance metadata, and `pgvector` embeddings indexed with HNSW (`vector_cosine_ops`). |

### 3.3 Proposal Threads & LangGraph Checkpoints
| Table | Migration | Purpose & Key Notes |
| --- | --- | --- |
| `threads` | `001`, `003` | Proposal thread metadata (`id`, `title`, `owner_id`, `ai_profile`, `metadata` including soft-hide `removedAt`). |
| `checkpoints`, `checkpoint_blobs`, `checkpoint_writes`, `checkpoint_migrations` | `001` | Managed exclusively by `@langchain/langgraph-checkpoint-postgres`. **Invariant: never edit rows manually.** |

### 3.4 Quality Gate, Claim Review & Durable Worker
| Table | Migration | Purpose & Key Notes |
| --- | --- | --- |
| `proposal_requirements`, `proposal_evidence_versions`, `proposal_requirement_section_map`, `proposal_quality_findings` | `007` | Persistent requirement coverage, evidence version bindings, and submission quality findings. |
| `proposal_claim_review_events` | `008` | Audit log of semantic claim verification runs and budget decisions. |
| `workflow_workers`, `workflow_jobs`, `workflow_audit_events`, `workflow_execution_settings` | `009` | Background worker registry, leased job queue (`status`, `diagnostic`, heartbeats, cancellation), and admin execution policy (`direct` / `background` / `automatic`). |

### 3.5 LLM Cost & Usage Observability
| Table / View | Migration | Purpose & Key Notes |
| --- | --- | --- |
| `llm_usage_events` | `010` | Per-call token counts (`input_tokens`, `output_tokens`, `cached_input_tokens`), USD cost, model, and unique `event_key` for idempotency. |
| `llm_workflow_usage_summary` | `010` | Aggregated SQL view rolling up total calls, tokens, and USD spend per proposal/workflow. |

---

## 4. Dedicated Vector Database Isolation (`db/vector_store_768.sql`)

Because `pgvector` columns have a fixed dimension (e.g., `vector(1536)` for OpenAI `text-embedding-3-small` vs. `vector(768)` for Gemini `gemini-embedding-001` or local `nomic-embed-text`), mixing dimensions in one table fails with a PostgreSQL dimension mismatch error.

To support multiple embedding profiles cleanly:
1. Keep accounts, threads, checkpoints, commercials, and observability in your primary database (`DATABASE_URL`).
2. Initialize a dedicated 768-dim vector database (e.g., `ai_app_gemini_vec`) using `db/vector_store_768.sql` and point `GEMINI_VECTOR_DATABASE_URL` to it.
3. Re-ingest source documents whenever switching to a new embedding space.

For step-by-step SQL commands (both dedicated vector DBs and in-place `DATABASE_URL` dimension changes), see [AI, Model & Embedding Configuration Guide — Changing Embedding Dimensions](AI_CONFIGURATION.md#6-step-by-step-changing-embedding-dimensions).
