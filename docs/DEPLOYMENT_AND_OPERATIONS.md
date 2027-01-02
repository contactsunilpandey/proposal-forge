# Deployment & Operations Guide

This guide covers database setup, environment configuration, pre-launch verification, running the web app and durable worker, monitoring, backups, and rollback.

---

## 1. PostgreSQL & `pgvector` Setup

1. Install **PostgreSQL 16+** with the **`pgvector`** extension (`CREATE EXTENSION IF NOT EXISTS vector;`).
2. Create the primary application database (e.g., `ai_app`).
3. If you plan to use 768-dimension embeddings (e.g., Gemini `gemini-embedding-001` or local `nomic-embed-text`) alongside 1536-dimension OpenAI embeddings, create a dedicated vector database (e.g., `ai_app_gemini_vec`) with `vector(768)` on `langchain_chunks.embedding` so embedding spaces stay isolated.

### Applying SQL Migrations
Run all numbered migrations in `db/migrations/` automatically via `npm run db:migrate`, or apply them individually with `psql` (see [Database Schema Reference](DATABASE_SCHEMA.md) for the full table-by-table breakdown):

```bash
# Recommended: apply all 001..010 migrations in order
npm run db:migrate

# Optional: initialize a dedicated 768-dim vector database (e.g., GEMINI_VECTOR_DATABASE_URL)
psql "$GEMINI_VECTOR_DATABASE_URL" -f db/vector_store_768.sql
```

*(LangGraph checkpoint tables — `checkpoints`, `checkpoint_blobs`, `checkpoint_writes` — are initialized automatically by `@langchain/langgraph-checkpoint-postgres` on first workflow run.)*

---

## 2. Environment & Secret Checklist

Configure these variables in `.env.local` (never commit `.env.local` or `.runtime/`):

### Required Core Variables
| Variable | Purpose | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Primary PostgreSQL connection string | Must contain `checkpoints`, `llm_usage_events`, `workflow_jobs`, and `users`. |
| `AUTH_SECRET` | Session cookie signing secret | Generate with `openssl rand -hex 32`; unique per environment. |
| `SESSION_COOKIE_SECURE` | Cookie `Secure` flag | Set `true` behind HTTPS in production; `false` only for local `http://localhost`. |
| `AI_PROVIDER` | Active LLM provider | `gemini`, `openai`, `anthropic`, `lmstudio`, or `ollama`. |

### Provider-Specific Variables
| Mode | Required Variables |
| --- | --- |
| **Google Gemini (Cloud)** | `GEMINI_API_KEY`, `GEMINI_MODEL` (e.g., `gemini-3.5-flash`), `GEMINI_FAST_MODEL` (e.g., `gemini-3.5-flash-lite`), `EMBEDDING_PROVIDER=gemini`, `EMBEDDING_MODEL=gemini-embedding-001`, `EMBEDDING_DIMENSIONS=768`, `GEMINI_VECTOR_DATABASE_URL` |
| **OpenAI (Cloud)** | `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_FAST_MODEL`, `EMBEDDING_PROVIDER=openai`, `EMBEDDING_DIMENSIONS=1536` |
| **Local-Only (LM Studio / Ollama)** | `AI_LOCAL_ONLY=true`, `AI_PROVIDER=lmstudio` (or `ollama`), `AI_MODEL`, `EMBEDDING_PROVIDER=lmstudio` (or `ollama`), `EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS=768`, `LMSTUDIO_BASE_URL` / `OLLAMA_BASE_URL` |

> **Fail-Closed Guarantee:** Setting `AI_LOCAL_ONLY=true` refuses to start model or embedding work if any cloud provider is configured.

> **Admin Runtime Switching & Full AI Reference:** For the complete variable reference (including generic `AI_API_KEY` / `AI_MODEL` / `AI_FAST_MODEL` setup, `.runtime/ai-profile.json` precedence, all 8 providers, and step-by-step embedding dimension changes), see the [**AI, Model & Embedding Configuration Guide**](AI_CONFIGURATION.md). Once provider API keys and optional dedicated vector DB URLs (`GEMINI_VECTOR_DATABASE_URL`, `OPENAI_VECTOR_DATABASE_URL`) are configured in `.env.local`, admins can also stage profile switches and manage **Automatic / Direct / Background** execution policy from the **AI Configuration** screen (see [User Manual — AI Configuration & Execution Policy](USER_MANUAL.md#ai-configuration--execution-policy-aiconfigurationpage-executionpolicypanel)). Profile switches stage to `.runtime/ai-profile.json` and require restarting both the web app and `npm run worker` when idle.

### Safety, Worker & Logging Controls (Recommended Defaults)
| Variable | Default | Purpose |
| --- | --- | --- |
| `CLAIM_REVIEW_BUDGET_USD` | `5` | Hard per-run USD ceiling for semantic claim verification. |
| `MAX_UPLOAD_FILE_BYTES` | `26214400` (`25 MB`) | Pre-buffer max single file upload size. |
| `MAX_UPLOAD_FILES_PER_REQUEST` | `20` | Max files per `/api/ingest` request. |
| `LOCAL_WORKER_LEASE_SECONDS` | `300` | Job lease duration for CPU-bound local models (paid providers default to `60`s). |
| `LOCAL_WORKER_HEARTBEAT_MS` | `30000` | Heartbeat interval for local workers (paid providers default to `10000`ms). |
| `LOG_FILE_ENABLED` | `true` | Writes redacted JSONL logs to `logs/application-YYYY-MM-DD-PID.jsonl` (10 MB rotation, 30-day retention). |
| `PG_BIN_DIR` | *(auto-detected)* | Optional directory containing `pg_dump` and `pg_restore` for `npm run verify:backup`. |

---

## 3. Initial Admin Account

Create an initial administrator without placing the password in shell history arguments:

```bash
ACCOUNT_PASSWORD="a-strong-unique-password" \
  npm run account:create -- admin@example.com "Admin User" admin
```

---

## 4. Pre-Launch Verification Gates

Run all four checks before deploying or promoting a release:

```bash
# 1. Typecheck and full Vitest suite
npx tsc --noEmit && npm test -- --run

# 2. Production Next.js build
npm run build

# 3. Non-destructive PostgreSQL backup & archive integrity check
npm run verify:backup

# 4. Idempotent observability migration check
psql "$DATABASE_URL" -f db/migrations/010_observability.sql
```

---

## 5. Starting & Monitoring the Platform

Run two managed processes (e.g., via `systemd`, `pm2`, or separate container processes):

```bash
# Process 1: Next.js Web Application
npm run start

# Process 2: Durable Background Workflow Worker
npm run worker
```

### Readiness Probe (`/api/health`)
```bash
curl -sS -i http://localhost:3000/api/health
```
- **`200 OK` (`"status": "ok"`):** PostgreSQL reachable (`SELECT 1`), required tables (`checkpoints`, `llm_usage_events`, `workflow_jobs`) present, and runtime profile valid.
- **`503 Service Unavailable` (`"status": "degraded"`):** Database unreachable or required tables missing. Never calls any LLM API and never leaks credentials or connection URIs.

### Logs & Cost Observability
- **Redacted Logs:** Structured JSONL in `logs/application-YYYY-MM-DD-PID.jsonl` (correlate by `jobId`, `proposalId`, and `correlationId`). Prompts, source text, and credentials are stripped by allowlist.
- **LLM Usage & Spend:** Inspect `llm_workflow_usage_summary` in PostgreSQL or query `/api/observability/usage` (authenticated).
- **Optional LangSmith Tracing:** LangChain/LangGraph natively honor `LANGSMITH_TRACING`, `LANGSMITH_API_KEY`, `LANGSMITH_PROJECT`, and `LANGSMITH_ENDPOINT` when set in `.env.local` (see `.env.example`). Leave `LANGSMITH_TRACING="false"` (or unset) in `AI_LOCAL_ONLY="true"` or strict-privacy deployments so trace payloads are never sent to external LangSmith endpoints.

---

## 6. Backups & Rollback

### Creating & Verifying Backups
```bash
mkdir -p backups
pg_dump --format=custom --no-owner --no-privileges \
  --file "backups/ai_app-$(date +%Y%m%d-%H%M%S).dump" "$DATABASE_URL"
npm run verify:backup
```

### Clean Rollback Procedure
1. **Stop `npm run start` and `npm run worker`** cleanly so active jobs release leases without interrupting checkpoint writes.
2. **Revert application code** to the previous known-good tag or commit (e.g., `git checkout <tag>`), then run `npm ci && npm run build`.
3. **Database rollback (only if needed):** Never manually edit `checkpoints` rows. Restore from your verified `.dump` archive using `pg_restore --clean --if-exists --dbname "$DATABASE_URL" <archive.dump>`.
4. **Restart the web app and worker**, verify `GET /api/health` returns `200 OK`, and confirm an existing proposal thread loads cleanly.
