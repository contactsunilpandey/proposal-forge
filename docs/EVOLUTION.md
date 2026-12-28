# Project Evolution & Engineering History

This document summarizes how **ProposalForge** evolved from an initial RAG prototype into a governed, manager-ready proposal platform — preserving the key architectural decisions and lessons learned along the way.

---

## Stage 1 — MVP UI & Basic RAG (Phase 1)
- Built the Next.js App Router workspace shell (sidebar, chat transcript, document upload).
- Connected PostgreSQL with `pgvector` for PDF text extraction, chunking, and dense cosine similarity retrieval.
- Validated basic end-to-end grounded Q&A over uploaded documents.

## Stage 2 — Stateful LangGraph Orchestration & Export (Phase 2)
- Replaced single-shot chat generation with a stateful **LangGraph** workflow (`Requirements → Gap Analysis → Section Drafting → Review → Export`) persisted via `@langchain/langgraph-checkpoint-postgres`.
- Added structured proposal sections (markdown + tables) and initial `.docx` / `.pdf` export capabilities.
- **Key Lesson:** Free-form LLM pricing summaries introduced subtle arithmetic drift; commercial ingestion was refactored into deterministic multi-table Excel (`xlsx`) parsing and reconciliation (`src/lib/costing/`).

## Stage 3 — Human-in-the-Loop Governance & Multi-Account Isolation (Phase 3)
- Introduced two explicit LangGraph interrupt gates:
  1. **Clarification Review:** Resolves ambiguous client requirements and identified gaps before drafting.
  2. **Manager Review:** Accountable review of quality findings, requirement coverage, editorial issues, and section instructions before final approval.
- Added role-based authentication (`admin`, `manager`, `author`), per-account source library isolation, proposal-level sharing, and reversible document archiving.
- Added **Hybrid RAG** (dense `pgvector` + keyword retrieval + reranking) and a **Durable Background Worker** (`scripts/workflow-worker.ts`) using PostgreSQL job leases, heartbeats, and fenced completion so long-running local-LLM jobs survive HTTP timeouts.
- Added **Multi-Provider AI Support** (OpenAI, Google Gemini, Anthropic, Ollama, LM Studio) with a strict fail-closed `AI_LOCAL_ONLY=true` guard and dedicated vector DB routing per embedding dimension.

## Stage 4 — Product Roadmap v1.1 & Release 3 Claim Verification
As real RFP runs exposed subtle failure modes (unapproved supplier commitments masquerading as client requirements, noisy false-positive blockers, and unbounded evaluator token spend), the product specification was formalized in [Product Roadmap v1.1](reference/product-roadmap-v1.1.md):

- **Classification-Aware Authority Policy:** Separated *client requirements* from *supplier commitments*, *commercial dependencies*, and *external facts* so the evaluator blocks genuine unapproved commitments without penalizing restated client scope.
- **Frozen Regression Fixtures:** Captured 13 real incident blockers and 27+ paired policy cases in `tests/fixtures/` so policy regressions are caught deterministically in CI without spending LLM tokens.
- **Evaluator Stabilization & Spending Guard:**
  - Enforced per-run USD budgets (`CLAIM_REVIEW_BUDGET_USD`), bounded retries, and idempotent usage logging (`llm_usage_events` + `llm_workflow_usage_summary`).
  - Added schema sanitization and constant-size batching for structured-output providers (eliminating 400 schema-complexity errors during large claim-review batches).
  - Reduced evaluator noise by filtering structural phase/table labels while keeping genuine blockers intact.
- **Multi-Scenario Verification:** Validated end-to-end across two distinct full RFP + commercial workbook scenarios (*Enterprise Platform RFP* and *Legacy ERP Data Migration*), confirming HITL authoritative text preservation, zero-duplicate usage accounting, deterministic commercial reconciliation, and zero confidentiality leaks across 2,000+ JSONL log lines.

## Stage 5 — Manager-Ready Production Pilot (Milestones M1–M3)
To ship a focused, reliable pilot without overbuilding deferred enterprise features, three pilot milestones were delivered via Spec-Driven Development:

- **M1 — Checkpoint-Derived Live Progress Visibility:** Added `deriveWorkflowProgress()` (`src/lib/workflow/workflow-progress.ts`), `workflow.progress` on `/api/threads/[id]`, redacted `worker.operation.progress` telemetry, and `<WorkflowProgressBar />` (`95%` at Manager Review → `100%` only after approval + final export; never estimated from elapsed time).
- **M2 — Watermarked Internal Draft DOCX Export:** Enforced fail-safe export mode resolution (`mode=draft` default vs. strict `422`-gated `mode=final`), cross-viewer `INTERNAL DRAFT — NOT FOR CLIENT DELIVERY` header/footer/cover banners + Internal Review Status summary table, and direct download controls in Manager Review.
- **M3 — Lean Production Deployment Readiness:** Added zero-secret `/api/health` readiness checks, pre-buffer upload size/type validation (`POST /api/ingest`, `POST /api/chat/documents/parse`), non-destructive `pg_dump`/`pg_restore` backup verification (`npm run verify:backup`), and the operations runbook.

## Stage 6 — Open-Source Preparation (Current)
- Tagged the pre-open-source baseline (`pre-open-source-cleanup`).
- Consolidated documentation into the clean `README.md` + `docs/` layout with a full User Manual and Architecture Guide.
