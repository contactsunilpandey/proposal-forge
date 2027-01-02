# ProposalForge

> **An open-source, evidence-grounded RFP & business proposal generation platform built with Next.js, LangGraph, and PostgreSQL (`pgvector`) — engineered for deterministic commercials, semantic claim verification, and human-in-the-loop (HITL) governance.**

[![CI](https://github.com/contactsunilpandey/proposal-forge/actions/workflows/ci.yml/badge.svg)](https://github.com/contactsunilpandey/proposal-forge/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Next.js 16](https://img.shields.io/badge/Next.js-16-black)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-blue)](https://www.typescriptlang.org/)
[![LangGraph](https://img.shields.io/badge/LangGraph-Stateful%20HITL-purple)](https://langchain-ai.github.io/langgraphjs/)
[![PostgreSQL + pgvector](https://img.shields.io/badge/PostgreSQL-pgvector-336791)](https://github.com/pgvector/pgvector)
[![Vitest](https://img.shields.io/badge/Tests-355%20Passing-brightgreen)](https://vitest.dev/)

---

## Why We Built This

Enterprise RFP and business proposal teams face a fundamental tension with generative AI:

- **Generic LLM wrappers hallucinate** supplier capabilities, certifications, SLAs, and delivery commitments that the organization never authorized.
- **Commercial numbers drift** when language models summarize or re-type pricing spreadsheets instead of computing totals deterministically.
- **Unreviewed drafts leak to clients** when there is no hard approval gate between a first AI draft and a client-ready Word document.
- **Confidential client RFPs cannot always leave the premises**, requiring a strict, fail-closed local-LLM mode alongside cloud model options.

**ProposalForge** solves this by treating proposal generation as a **governed, resumable engineering workflow** rather than a single chat prompt: every claim is traceable to an uploaded source, every commercial table is computed deterministically from Excel workbooks, every long-running workflow checkpoints safely to PostgreSQL, and no final client DOCX can be exported until an accountable manager resolves blockers and explicitly approves.

---

## Where We Are Today (Manager-Ready Production Pilot)

The platform has completed its core foundations, Release 3 semantic claim-verification & remediation cycle, and all three pilot-readiness milestones:

- **Multi-Format Document Ingestion & Isolated Libraries:** Upload PDF, DOCX, DOC, XLSX, XLS, CSV, TXT, and Markdown with pre-buffer file-size/type validation, multi-table spreadsheet extraction, and per-account source isolation (`admin`, `manager`, `author`).
- **Hybrid RAG & Traceable Evidence:** Dense `pgvector` cosine search + keyword retrieval + reranking, linking proposal sections to exact source IDs, pages, worksheets, and cell ranges.
- **Deterministic Commercial Costing:** Multi-table XLSX commercial parsing and reconciliation without LLM arithmetic.
- **Stateful LangGraph Orchestration & Durable Background Worker:** PostgreSQL-backed checkpoints with two explicit Human-in-the-Loop interrupt gates (**Clarification Review** and **Manager Review**), plus a lease/heartbeat background worker (`npm run worker`) for long-running or local-model jobs.
- **Semantic Claim Verification & Editorial Quality Gate:** Classifies material claims against authoritative evidence, flags unapproved supplier commitments and unresolved dependencies, and enforces bounded per-run LLM spend caps.
- **Checkpoint-Derived Live Progress Visibility:** Real-time progress bar (`%`, current stage, `Section X of Y`, claim-review count, last safe checkpoint, active model, informational elapsed timer) derived strictly from persisted checkpoints (`95%` at Manager Review → `100%` only after approval + final export).
- **Watermarked Internal Draft vs. Strict Final DOCX Export:**
  - `mode=draft` (default) produces a cross-viewer watermarked **`INTERNAL DRAFT — NOT FOR CLIENT DELIVERY`** Word document with an Internal Review Status blocker summary for offline review.
  - `mode=final` enforces a strict `422` gate requiring explicit manager approval and zero blocking quality/editorial findings before generating a clean client-facing `.docx`.
- **Multi-Provider AI with Fail-Closed Local Mode:** Supports OpenAI, Google Gemini (including hybrid drafting/fast models and dedicated 768-dim vector DBs), Anthropic, Ollama, and LM Studio. Setting `AI_LOCAL_ONLY=true` fails closed against cloud routing.
- **Operational Readiness & Observability:** `/api/health` readiness probe (zero tokens, zero secrets), redacted JSONL logging, PostgreSQL LLM token/cost ledger (`llm_usage_events`), and non-destructive `pg_dump` / `pg_restore` backup verification (`npm run verify:backup`).

---

## Quickstart

### Prerequisites
- **Node.js 20+** and `npm`
- **PostgreSQL 16+** with the **`pgvector`** extension enabled
- An API key for your chosen cloud provider (e.g., `GEMINI_API_KEY` or `OPENAI_API_KEY`), **or** a local runtime (**LM Studio** / **Ollama**) for `AI_LOCAL_ONLY=true`

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment (`.env.local`)
Copy the zero-secret template and fill in your local values (see [Deployment & Operations Guide](docs/DEPLOYMENT_AND_OPERATIONS.md) for the full variable reference):

```bash
cp .env.example .env.local
```

```env
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/ai_app"
AUTH_SECRET="replace-with-openssl-rand-hex-32"
SESSION_COOKIE_SECURE="false" # Set "true" behind HTTPS in production

# Example: Cloud Gemini (hybrid full + fast) or switch to openai / lmstudio / ollama
AI_PROVIDER="gemini"
AI_LOCAL_ONLY="false"
GEMINI_API_KEY="your-api-key"
GEMINI_MODEL="gemini-3.5-flash"
GEMINI_FAST_MODEL="gemini-3.5-flash-lite"
EMBEDDING_PROVIDER="gemini"
EMBEDDING_MODEL="gemini-embedding-001"
EMBEDDING_DIMENSIONS="768"
GEMINI_VECTOR_DATABASE_URL="postgresql://postgres:postgres@localhost:5432/ai_app_gemini_vec"

# Safety & Upload Guards
CLAIM_REVIEW_BUDGET_USD="5"
MAX_UPLOAD_FILE_BYTES="26214400"
MAX_UPLOAD_FILES_PER_REQUEST="20"
```

### 3. Apply Database Migrations & Create Admin Account
Apply the numbered SQL migrations in `db/migrations/` (see [Database Schema Reference](docs/DATABASE_SCHEMA.md)), then create your first administrator account:

```bash
npm run db:migrate
ACCOUNT_PASSWORD="a-strong-password" npm run account:create -- admin@example.com "Admin User" admin
```

### 4. Launch the Application & Background Worker
Start the web app and durable workflow worker in separate terminals:

```bash
# Development
npm run dev
npm run worker

# Production
npm run build
npm run start
npm run worker
```

Open [http://localhost:3000](http://localhost:3000) and sign in.

### 5. Try the Anonymized Sample RFP Pack
To exercise ingestion, deterministic multi-table XLSX reconciliation, Clarification Review, and Manager Review right away without preparing your own documents, upload the compact synthetic fixture pack in [`examples/sample-rfps/acme-cloud-migration/`](examples/sample-rfps/acme-cloud-migration/) (see [`examples/sample-rfps/README.md`](examples/sample-rfps/README.md) for the full catalog and how to contribute additional anonymized packs).

---

## Verification, Health Checks & Backups

Run these built-in checks before deploying or after making changes:

```bash
# 1. Typecheck & full automated test suite (76 test files / 355 tests)
npx tsc --noEmit && npm test -- --run

# 2. Production Next.js build
npm run build

# 3. Non-destructive PostgreSQL backup & archive integrity check
npm run verify:backup

# 4. Live readiness probe (returns 200 ok or 503 degraded; zero LLM calls)
curl -sS -i http://localhost:3000/api/health
```

---

## Documentation Index

| Document | What You'll Find |
| --- | --- |
| [**User Manual**](docs/USER_MANUAL.md) | Complete guide to every UI screen, panel, and tab; step-by-step workflow walkthrough; expected outputs; Draft vs. Final DOCX exports. |
| [**Architecture Guide**](docs/ARCHITECTURE.md) | System diagram, full `src/lib/*` submodule map and interrelationships, LangGraph state machine, RAG/vector DB isolation, and security model. |
| [**Database Schema**](docs/DATABASE_SCHEMA.md) | Mermaid ER diagram, numbered `db/migrations/` reference, table-by-table guide, and dedicated `pgvector` dimension isolation. |
| [**Project Evolution**](docs/EVOLUTION.md) | How the platform evolved from Phase 1 MVP through LangGraph HITL, Release 3 Claim Verification, and Pilot M1–M3 milestones. |
| [**Product Roadmap**](docs/ROADMAP.md) | Current release status, governing safety invariants, and deferred post-pilot Releases 4–10 (collaborative review, governed org knowledge, enterprise hardening). |
| [**Deployment & Operations**](docs/DEPLOYMENT_AND_OPERATIONS.md) | Environment & secret checklist, ordered DB migrations, local vs. cloud AI profiles, worker tuning, `/api/health`, backup/rollback runbook. |
| [**AI & Embedding Configuration**](docs/AI_CONFIGURATION.md) | Complete guide to `AI_*` generic vs. provider-specific keys, `.runtime/ai-profile.json` precedence, primary vs. fast model routing, copy-paste provider recipes, and step-by-step embedding dimension changes. |
| [**Testing & Evaluation**](docs/TESTING_AND_EVALUATION.md) | Unit/UI testing, claim-policy & frozen incident regression fixtures, RAG evaluation harness, and acceptance rubric. |
| [**Product Roadmap v1.1 (Full Reference)**](docs/reference/product-roadmap-v1.1.md) | Complete governing specification for Releases 1–10 and safety invariants. |
| [**Contributing Guide**](CONTRIBUTING.md) | Branching, Conventional Commits, Spec-Driven Development workflow, and non-negotiable architectural invariants. |

---

## Roadmap Snapshot (What's Next)

With the Manager-Ready Production Pilot complete, post-pilot development is organized around four major horizons (see [docs/ROADMAP.md](docs/ROADMAP.md)):

- **Release 4 — Human Control & Collaborative Review:** Immutable revision ledger, per-commitment authorization matrix, section/paragraph locks, before/after diffs, and threaded review comments.
- **Release 5 — Governed Organizational Knowledge:** Tenant-scoped immutable published company profiles, certifications, case studies, approved clauses, and rate cards with expiry enforcement.
- **Release 6 — Full Enterprise Hardening:** Upload malware scanning, formal load/soak testing, automated retention policies, and multi-region failover.
- **Releases 7–10 — Commercial & Lifecycle Intelligence:** Commercial intelligence, Opportunity/Compliance Red-Team, Win/Loss outcome analytics, and interactive client proposal portals.

---

## Contributing & License

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), and [SECURITY.md](SECURITY.md) before opening a Pull Request.

Licensed under the [MIT License](LICENSE).
