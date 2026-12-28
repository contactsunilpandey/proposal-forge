# Architecture Guide — Submodules & System Design

This document maps every major subsystem in **ProposalForge**, explains how submodules relate to one another, and documents the data, checkpointing, and security boundaries.

---

## 1. High-Level System Architecture

```mermaid
flowchart TB
    User["Browser UI (Next.js App Router + React 19)"]
    API["Next.js API Routes (src/app/api/*)"]
    Auth["Auth & Ownership Guard (src/lib/auth)"]
    Ingest["Ingestion & Upload Validation (src/lib/ingestion)"]
    Costing["Deterministic Commercial Costing (src/lib/costing)"]
    Retrieval["Hybrid RAG & Reranker (src/lib/retrieval)"]
    Workflow["LangGraph State Machine & Executors (src/lib/workflow)"]
    Worker["Durable Background Worker (scripts/workflow-worker.ts)"]
    Proposal["Quality Gate, Claim Evaluator, Editorial & DOCX Export (src/lib/proposal)"]
    AI["Multi-Provider AI & Local-Only Guard (src/lib/ai)"]
    Obs["Redacted Logger, Cost Ledger & Health (src/lib/observability)"]
    PG[("PostgreSQL Primary DB (checkpoints, users, documents, workflow_jobs, llm_usage_events)")]
    Vec[("PostgreSQL pgvector Store (langchain_chunks — primary or dedicated embedding DB)")]
    LLM["LLM & Embedding Providers (Gemini / OpenAI / Anthropic / Ollama / LM Studio)"]

    User --> API
    API --> Auth
    API --> Ingest
    API --> Workflow
    API --> Proposal
    API --> Obs

    Ingest --> Costing
    Ingest --> Vec
    Ingest --> PG

    Workflow --> Retrieval
    Workflow --> Proposal
    Workflow --> AI
    Workflow --> PG
    Worker --> PG
    Worker --> Workflow
    Worker --> Obs

    Retrieval --> Vec
    Retrieval --> PG
    Proposal --> AI
    Proposal --> Costing
    AI --> LLM
    AI --> Obs
    Obs --> PG
```

---

## 2. Submodule Catalog & Interrelationships

All core domain logic lives under `src/lib/`, cleanly separated from Next.js route handlers (`src/app/api/`) and React UI components (`src/components/`).

### 2.1 Authentication & Isolation (`src/lib/auth/`)
- **Responsibility:** Password hashing (`password.ts`), signed HTTP-only session cookies, RBAC (`admin`, `manager`, `author`), account ownership, and per-proposal collaborator access checks (`session.ts`).
- **Interacts With:** Called first by every protected API route (`src/app/api/*`) and export handler (`src/lib/proposal/docx-export.ts`) before reading any LangGraph checkpoint, source document, or usage record.

### 2.2 Document Ingestion & Upload Validation (`src/lib/ingestion/`)
- **Responsibility:**
  - `upload-validation.ts` — Pre-buffer validation of file extension allowlist, non-empty size, per-file byte ceiling, and batch count.
  - `storage/` — Preserves original uploaded files safely on disk.
  - `parsers/` — Format-specific extractors for PDF (`pdf-parse`), DOCX (`mammoth`), XLSX/XLS/CSV (`xlsx` with multi-table sheet support), and plain text/Markdown.
  - `chunking/` & `langchain/` — Normalizes sections, tables, and figures into structured chunks with provenance metadata (`sourceId`, `pageNumber`, `worksheetName`, `cellRange`, `rowIndex`).
  - `services/` — Orchestrates end-to-end ingestion (`DocumentIngestionService`).
- **Interacts With:** Persists normalized documents via `src/lib/knowledge/`, stores commercial tables via `src/lib/costing/`, and indexes chunk embeddings via `src/lib/ai/` + `src/lib/vectorStoreLang.ts`.

### 2.3 Knowledge & Deterministic Commercial Costing (`src/lib/knowledge/`, `src/lib/costing/`)
- **Responsibility:**
  - `src/lib/knowledge/` — CRUD and reversible archiving for account-isolated source documents.
  - `src/lib/costing/` — Deterministic extraction, persistence, and reconciliation of multi-table Excel commercial workbooks (`commercial-costing.repository.ts`, `commercial-reconciliation.ts`).
- **Invariant:** Financial totals and commercial tables are **never** computed by an LLM; they are injected deterministically into proposal sections and verified during quality checks.

### 2.4 Hybrid Retrieval & Reranking (`src/lib/retrieval/`)
- **Responsibility:** Combines dense `pgvector` cosine similarity search with keyword matching and reranking (`reranker.ts`), strictly filtered by account ownership, proposal scope, and non-archived status (`retriever-isolation.test.ts`).
- **Interacts With:** Supplies traceable `EvidenceReference` objects to `src/lib/workflow/` drafting nodes and `src/lib/proposal/` claim evaluation.

### 2.5 Multi-Provider AI Runtime (`src/lib/ai/`, `src/lib/llm.ts`, `src/lib/embeddings.ts`)
- **Responsibility:**
  - `runtime-profile.ts` & `runtime-selection.ts` — Resolves the active chat model, fast model, embedding model, embedding dimensions, and vector DB connection string from environment + `.runtime/ai-profile.json`.
  - **Fail-Closed Local Guard:** If `AI_LOCAL_ONLY=true`, throws immediately if any cloud provider is selected for either chat or embeddings.
  - `chat-model.ts` — Provider factory supporting OpenAI, Google Gemini (including OpenAPI 3.0 schema sanitization for structured outputs), Anthropic, Ollama, and LM Studio.
  - `local-prompt-budget.ts` — Tightens prompt/context budgets automatically when running small local models.
- **Interacts With:** Used by `src/lib/workflow/` and `src/lib/proposal/`; logs token and cost telemetry to `src/lib/observability/`.

### 2.6 Stateful Workflow Engine & Durable Worker (`src/lib/workflow/`, `scripts/workflow-worker.ts`)
- **Responsibility:**
  - `graph.ts`, `nodes.ts`, `state.ts` — Compiled LangGraph state machine persisted in PostgreSQL (`checkpoints` table) with two explicit HITL interrupt gates (**Clarification Review** and **Manager Review**).
  - `review-executor.ts`, `review-draft.ts`, `reopen-manager-review.ts` — Applies human clarification and manager decisions safely without manually editing checkpoint rows.
  - `workflow-progress.ts` — Pure deterministic `deriveWorkflowProgress()` computing `%`, current stage, `Section X of Y`, claim-review count, and last safe checkpoint strictly from persisted LangGraph state.
  - `execution-policy.ts` & `scripts/workflow-worker.ts` — Durable PostgreSQL job queue (`workflow_jobs`) with leases, heartbeats, idempotency keys, cancellation boundaries, and fenced completion so heavy/local-LLM runs execute reliably outside HTTP request timeouts.
- **Interacts With:** Invoked by `/api/proposal/workflow`, `/api/proposal/review`, and `scripts/workflow-worker.ts`; read by `/api/threads/[id]` to drive `<WorkflowProgressBar />` and workspace state.

### 2.7 Proposal Quality, Claim Verification, Editorial Review & Export (`src/lib/proposal/`)
- **Responsibility:**
  - `structured-content.ts`, `section-plan.ts`, `proposal-quality.ts` — Structured section schema, evidence collection, and draft finalization.
  - `claim-review.ts`, `claim-review-model.ts`, `review-budget.ts`, `numeric-evidence.ts` — Classification-aware semantic claim evaluator (distinguishes client requirements from supplier commitments, enforces `CLAIM_REVIEW_BUDGET_USD`, uses constant-size batch schemas for Gemini, filters bare structural labels).
  - `editorial-review.ts` — Deterministic writing/duplication/clarity checks.
  - `quality-gate.ts`, `quality-actions.ts`, `requirement-mapping.ts` — Aggregates quality, coverage, and editorial findings into Manager Review groups and blocking gates.
  - `docx-export.ts` — Pure `buildProposalDocxBuffer()` + `GET /api/proposal/[id]/export` route:
    - `mode=draft` (default): cross-viewer `INTERNAL DRAFT — NOT FOR CLIENT DELIVERY` header/footer/cover banners + Internal Review Status summary.
    - `mode=final`: strict `422` gate requiring `managerApproved === true` and zero blocking findings before emitting a clean client-facing `.docx`.

### 2.8 Observability, Logging & Health (`src/lib/observability/`)
- **Responsibility:**
  - `logger.ts` — Allowlist-based redacted JSONL logger (`logs/application-YYYY-MM-DD-PID.jsonl`) with rotation and retention; strips prompts, prose, and credentials.
  - `pricing.ts` & usage ledger — Idempotent per-call token/USD tracking into `llm_usage_events` and the `llm_workflow_usage_summary` view.
  - `health.ts` & `src/app/api/health/route.ts` — Zero-token, zero-secret readiness check verifying Postgres `SELECT 1`, required tables, and runtime profile validity.

---

## 3. Data & Storage Architecture

For the complete ER diagram, table-by-table reference, and numbered SQL migrations, see [docs/DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).

- **Primary PostgreSQL Database (`DATABASE_URL`):**
  - **Auth & Access:** `users`, proposal access assignments, password reset tokens.
  - **Documents & Costing:** normalized documents, chunks metadata, archived flags, deterministic commercial tables.
  - **LangGraph State:** `checkpoints`, `checkpoint_blobs`, `checkpoint_writes` (managed exclusively by LangGraph's Postgres checkpointer).
  - **Durable Execution:** `workflow_jobs` (leases, heartbeats, status, safe error diagnostics).
  - **Observability:** `llm_usage_events`, `llm_workflow_usage_summary`.
- **Vector Store (`pgvector` — `langchain_chunks`):**
  - Stored either in the primary database or in a dedicated embedding-dimension-specific database (e.g., `GEMINI_VECTOR_DATABASE_URL` with `vector(768)` + cosine HNSW index) so switching between 1536-dim OpenAI embeddings and 768-dim Gemini/local embeddings never collides.
