# Testing, Regression Fixtures & Evaluation Guide

This guide explains how to run the automated test suite, what the regression fixtures protect, and how to evaluate retrieval and proposal quality.

---

## 1. Automated Test Suite (Vitest + TypeScript)

All tests run locally with **zero paid LLM API calls** and no live database requirement:

```bash
# Typecheck
npx tsc --noEmit

# Run all 76 Vitest test files (355 tests)
npm test -- --run

# Watch mode during development
npm test
```

### What Is Covered
- **Auth & Isolation:** Password hashing, session ownership checks, and retriever tenant/proposal isolation (`src/lib/retrieval/retriever-isolation.test.ts`).
- **Ingestion & Upload Guards:** Pre-buffer file extension, empty-file, size-limit, and batch-count validation (`src/lib/ingestion/upload-validation.test.ts`).
- **Deterministic Commercials:** Multi-table XLSX commercial parsing and reconciliation (`src/lib/costing/commercial-reconciliation.test.ts`, `commercial-costing.repository.test.ts`).
- **AI Runtime & Providers:** Multi-provider routing, `AI_LOCAL_ONLY=true` fail-closed enforcement, embedding dimension profiles, and Gemini OpenAPI schema sanitization (`src/lib/ai/runtime-profile.test.ts`, `chat-model.test.ts`, `embeddings.test.ts`).
- **Workflow & Progress:** Checkpoint-derived progress percentages (`workflow-progress.test.ts`), workflow status, execution policies, Manager Review reopen/draft persistence (`reopen-manager-review.test.ts`, `review-checkpoint.test.ts`).
- **Claim Review, Quality Gate & Editorial:** 70+ policy and frozen incident regression tests (`src/lib/proposal/claim-review.test.ts`, `release3-fixture-integrity.test.ts`, `claim-review-model.test.ts`, `review-budget.test.ts`, `numeric-evidence.test.ts`, `editorial-review.test.ts`).
- **DOCX Export:** Fail-safe export mode resolution + live `.docx` ZIP/XML inspection verifying watermark presence in `draft` mode and zero leakage in `final` mode (`src/lib/proposal/docx-export.test.ts`, `src/app/api/proposal/[id]/export/route.test.ts`).
- **Observability & Health:** Redacted logger allowlist (`src/lib/observability/logger.test.ts`), pricing math (`pricing.test.ts`), and `/api/health` readiness checks (`health.test.ts`).
- **UI Components:** `WorkflowProgressBar`, `ManagerReview`, `ClarificationReview`, `ProposalDocument`, `ProposalSetupWizard`, `EditorialFindings`, `AppSidebar`, `ReviewNavigator`, `ThreadActionDialog`.

---

## 2. Regression Fixtures (`tests/fixtures/`)

Key Release 3 quality-gate invariants are locked down by deterministic JSON fixtures under `tests/fixtures/`:

| Fixture File | Purpose |
| --- | --- |
| `tests/fixtures/release3-claim-policy-fixtures.json` | Paired claim-classification policy cases testing client requirements vs. unapproved supplier commitments, commercial dependencies, and evidence-backed claims. |
| `tests/fixtures/release3-incident-13-blockers.json` | 13 frozen real-world blocker incidents preserved as permanent regression guards (`release3-fixture-integrity.test.ts`). |
| `tests/fixtures/release3-policy-baseline-results.json` | Recorded policy baseline reference outputs. |
| `tests/fixtures/synthetic-orion-vale-02.json` | Synthetic retrieval evaluation dataset used by `npm run evaluate:rag`. |

> **Rule:** Never delete or weaken frozen incident fixtures to make a failing test pass. Fix the underlying classifier, writer, or policy logic instead.

---

## 3. Operational & Evaluation CLI Scripts

| Command | What It Checks |
| --- | --- |
| `npm run verify:backup` | Runs a non-destructive `pg_dump -Fc` + `pg_restore --list` archive check against `DATABASE_URL` and confirms core tables exist. |
| `npm run check:durable-jobs` | Verifies durable background job queue health and stale-lease handling. |
| `npm run check:local-ai` | Checks local-model feasibility and prompt budget compliance (`LM Studio` / `Ollama`). |
| `npm run check:release3-evaluator` | Runs offline evaluator readiness checks against policy fixtures. |
| `npm run evaluate:rag` | Runs the synthetic hybrid-retrieval evaluation harness against `tests/fixtures/synthetic-orion-vale-02.json`. |
