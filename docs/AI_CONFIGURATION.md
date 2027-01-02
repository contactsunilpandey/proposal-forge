# AI, Model & Embedding Configuration Guide

This guide is the single source of truth for configuring LLMs, fast/evaluator models, embeddings, vector dimensions, local-only mode, and Admin UI profile switching in ProposalForge.

---

## 1. Quick Start (4 Lines in `.env.local`)

For any single-provider setup, you only need the generic `AI_*` variables in `.env.local`:

```bash
AI_PROVIDER="gemini"                # gemini | openai | anthropic | lmstudio | ollama | grok | xai | openai_compatible
AI_API_KEY="your-api-key"           # Shared automatically with embeddings when EMBEDDING_PROVIDER matches AI_PROVIDER
AI_MODEL="gemini-3.5-flash"         # Primary model (drafting, analysis, review)
AI_FAST_MODEL="gemini-3.5-flash-lite" # Fast model (titles, atomic claim verification)
```

> **Switching providers?** Change those 4 lines (plus `EMBEDDING_*` if your embedding model or dimension changes) and **restart both the Next.js app and `npm run worker`**.

---

## 2. How Configuration Is Resolved (`.env.local` vs. `.runtime/ai-profile.json`)

ProposalForge uses a **two-layer configuration model** implemented in `src/lib/ai/runtime-selection.ts` and `src/lib/ai/runtime-profile.ts`:

```mermaid
flowchart TD
    Boot["Server / Worker Boot"] --> ReadFile["Read .runtime/ai-profile.json<br/>(once at startup)"]
    ReadFile -->|Missing or selection = 'configured'| EnvMode["Configured Mode (.env.local)"]
    ReadFile -->|selection = gemini / gemini-full / openai / openai-full| UiMode["Admin UI Override Mode"]

    EnvMode --> Generic["AI_MODEL / AI_FAST_MODEL / AI_API_KEY / AI_BASE_URL"]
    Generic -->|If unset| ProvFallback["Provider-specific fallback<br/>(GEMINI_*, OPENAI_*, ANTHROPIC_*, XAI_*)"]
    ProvFallback -->|If unset| Defaults["Built-in provider defaults"]

    UiMode --> ProvOnly["Uses GEMINI_* or OPENAI_* exclusively<br/>(local AI_* values never leak in)"]
    UiMode -->|'-full' profile| VecDB["Routes vectors to GEMINI_VECTOR_DATABASE_URL<br/>or OPENAI_VECTOR_DATABASE_URL"]
```

### What Is `.runtime/ai-profile.json`?
- **Location:** `<repo-root>/.runtime/ai-profile.json` (git-ignored via `.gitignore`).
- **How it is created:** It does **not** exist in a fresh clone. The server creates it automatically when an admin clicks **Stage selected profile** on **Admin → AI Configuration** (`POST /api/admin/ai-profile`).
- **Precedence:** If `.runtime/ai-profile.json` contains `"gemini"`, `"gemini-full"`, `"openai"`, or `"openai-full"`, it **overrides** `AI_PROVIDER`, `AI_MODEL`, `AI_FAST_MODEL`, and `AI_API_KEY` from `.env.local` and reads the corresponding `GEMINI_*` or `OPENAI_*` variables instead.
- **Returning full control to `.env.local`:** Either select **Local full profile** (`configured`) in the Admin UI and restart, or delete `.runtime/ai-profile.json` and restart.
- **Why a restart is required:** Both `bootSelection` (`runtime-selection.ts`) and the workflow model instances (`model` and `fastModel` in `src/lib/workflow/nodes.ts`) are initialized once at process startup. Always restart **both** the Next.js server (`npm run dev` / `npm start`) and the background worker (`npm run worker`) after changing `.env.local` or staging a profile.

### Resolution Priority Table (`"configured"` Mode)

| Setting | Resolution order (first non-empty value wins) |
| --- | --- |
| `provider` | `AI_PROVIDER` → `"openai"` |
| `model` | `AI_MODEL` → `<PROVIDER>_MODEL` → built-in provider default |
| `fastModel` | `AI_FAST_MODEL` → `<PROVIDER>_FAST_MODEL` → resolved `model` |
| `apiKey` | `AI_API_KEY` → `<PROVIDER>_API_KEY` → local placeholder (`"lmstudio"` / `"ollama"`) or `""` |
| `baseURL` | `AI_BASE_URL` → `<PROVIDER>_BASE_URL` → built-in provider default |
| `embeddingProvider` | `EMBEDDING_PROVIDER` → `AI_PROVIDER` (if supported for embeddings) → `"openai"` |
| `embeddingModel` | `EMBEDDING_MODEL` → provider default (`text-embedding-3-small`, `gemini-embedding-001`, or `text-embedding-nomic-embed-text-v1.5`) |
| `embeddingDimensions` | `EMBEDDING_DIMENSIONS` → `1536` (OpenAI) or `768` (Gemini / local) |
| `embeddingApiKey` | `EMBEDDING_API_KEY` → `apiKey` (when `EMBEDDING_PROVIDER === AI_PROVIDER`) → `<EMBEDDING_PROVIDER>_API_KEY` |

---

## 3. Primary vs. Fast Model Routing

ProposalForge splits workflow LLM calls into two tiers (`src/lib/ai/chat-model.ts` & `src/lib/workflow/nodes.ts`):

| Tier | Env Variable | Temperature | Used For |
| --- | --- | --- | --- |
| **Primary (`model`)** | `AI_MODEL` (or `<PROVIDER>_MODEL`) | `0.2` | Requirement analysis, gap analysis, drafting proposal sections, AI consistency review, section regeneration, and streaming chat (`/api/chat`). |
| **Fast (`fastModel`)** | `AI_FAST_MODEL` (or `<PROVIDER>_FAST_MODEL`) | `0` | Proposal title generation (`generateTitleNode`) and high-volume **atomic claim verification** (`createClaimReviewer`). |

Pairing a stronger primary model (e.g., `gemini-3.5-flash`) with a lighter fast model (e.g., `gemini-3.5-flash-lite`) significantly lowers claim-verification cost and latency. If you omit `AI_FAST_MODEL`, it automatically defaults to your primary `model`.

---

## 4. Copy-Paste Provider Recipes (`.env.local`)

### A. Google Gemini (Cloud — Hybrid Primary + Fast)
```bash
AI_PROVIDER="gemini"
AI_LOCAL_ONLY="false"
AI_API_KEY="AIza..."
AI_MODEL="gemini-3.5-flash"
AI_FAST_MODEL="gemini-3.5-flash-lite"
EMBEDDING_PROVIDER="gemini"
EMBEDDING_MODEL="gemini-embedding-001"
EMBEDDING_DIMENSIONS="768"
```
*(Or use `GEMINI_API_KEY` / `GEMINI_MODEL` / `GEMINI_FAST_MODEL` if you also want Admin UI profile switching enabled.)*

### B. OpenAI (Cloud)
```bash
AI_PROVIDER="openai"
AI_LOCAL_ONLY="false"
AI_API_KEY="sk-..."
AI_MODEL="gpt-4.1-mini"
AI_FAST_MODEL="gpt-4.1-mini"
EMBEDDING_PROVIDER="openai"
EMBEDDING_MODEL="text-embedding-3-small"
EMBEDDING_DIMENSIONS="1536"
```

### C. Anthropic Claude (Chat) + OpenAI or Local Embeddings
Anthropic does not provide an embeddings endpoint, so pair it with `openai`, `gemini`, `lmstudio`, or `ollama` for embeddings:
```bash
AI_PROVIDER="anthropic"
AI_LOCAL_ONLY="false"
AI_API_KEY="sk-ant-..."
AI_MODEL="claude-sonnet-4-5"
AI_FAST_MODEL="claude-haiku-4-5"
EMBEDDING_PROVIDER="openai"
EMBEDDING_API_KEY="sk-..."
EMBEDDING_MODEL="text-embedding-3-small"
EMBEDDING_DIMENSIONS="1536"
```

### D. Local-Only: LM Studio (Zero Cloud Calls)
```bash
AI_PROVIDER="lmstudio"
AI_LOCAL_ONLY="true"
AI_MODEL="qwen/qwen3-4b-2507"
LMSTUDIO_BASE_URL="http://127.0.0.1:1234/v1"
EMBEDDING_PROVIDER="lmstudio"
EMBEDDING_MODEL="text-embedding-nomic-embed-text-v1.5"
EMBEDDING_DIMENSIONS="768"
```

### E. Local-Only: Ollama (Zero Cloud Calls)
```bash
AI_PROVIDER="ollama"
AI_LOCAL_ONLY="true"
AI_MODEL="qwen3:4b-instruct-2507-q4_K_M"
OLLAMA_BASE_URL="http://127.0.0.1:11434/v1"
EMBEDDING_PROVIDER="ollama"
EMBEDDING_MODEL="nomic-embed-text"
EMBEDDING_DIMENSIONS="768"
```

> **Fail-Closed Guarantee:** When `AI_LOCAL_ONLY="true"`, `runtimeProfile()` throws at startup if either `AI_PROVIDER` or `EMBEDDING_PROVIDER` is not `lmstudio` or `ollama`. Also keep `LANGSMITH_TRACING="false"` (or unset) so LangChain does not send traces to LangSmith cloud.

### F. xAI / Grok
```bash
AI_PROVIDER="xai" # or "grok"
AI_LOCAL_ONLY="false"
AI_API_KEY="xai-..."
AI_MODEL="grok-4-fast-non-reasoning"
EMBEDDING_PROVIDER="openai"
EMBEDDING_API_KEY="sk-..."
EMBEDDING_DIMENSIONS="1536"
```

### G. OpenAI-Compatible Gateways (LiteLLM, Portkey, vLLM, OpenRouter)
```bash
AI_PROVIDER="openai_compatible"
AI_LOCAL_ONLY="false"
AI_BASE_URL="http://127.0.0.1:4000/v1"
AI_API_KEY="your-gateway-key"
AI_MODEL="your-routed-model-alias"
AI_FAST_MODEL="your-fast-model-alias"
EMBEDDING_PROVIDER="openai"
EMBEDDING_API_KEY="sk-..."
EMBEDDING_DIMENSIONS="1536"
```

---

## 5. Complete AI Environment Variable Reference

### Core Chat & Provider Variables
| Variable | Default | Purpose |
| --- | --- | --- |
| `AI_PROVIDER` | `openai` | Active LLM provider: `gemini`, `openai`, `anthropic`, `lmstudio`, `ollama`, `grok`, `xai`, `openai_compatible`. |
| `AI_LOCAL_ONLY` | `false` | Set `"true"` to fail closed against any cloud chat or embedding provider. |
| `AI_API_KEY` | *(none)* | Generic API key for any provider in `"configured"` mode. |
| `AI_MODEL` | *(provider default)* | Generic primary model override in `"configured"` mode. |
| `AI_FAST_MODEL` | *(resolved `model`)* | Generic fast/evaluator model override in `"configured"` mode. |
| `AI_BASE_URL` | *(provider default)* | Generic base URL override (required for `AI_PROVIDER="openai_compatible"`). |
| `AI_PROFILE` | `local` or `AI_PROVIDER` | Optional display name for the active profile in `"configured"` mode. |

### Provider-Specific Variables (Required for Multi-Provider Admin UI Switching)
| Provider | Variables | Built-in Defaults |
| --- | --- | --- |
| **Gemini** | `GEMINI_API_KEY` (or `GOOGLE_API_KEY`), `GEMINI_MODEL`, `GEMINI_FAST_MODEL`, `GEMINI_BASE_URL`, `GEMINI_EMBEDDING_MODEL`, `GEMINI_EMBEDDING_DIMENSIONS`, `GEMINI_VECTOR_DATABASE_URL` | Model: `gemini-3.5-flash-lite`, Embeddings: `gemini-embedding-001` (`768`-dim), Base URL: `https://generativelanguage.googleapis.com/v1beta/openai/` |
| **OpenAI** | `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_FAST_MODEL`, `OPENAI_VECTOR_DATABASE_URL` | Model: `gpt-4.1-mini`, Embeddings: `text-embedding-3-small` (`1536`-dim) |
| **Anthropic** | `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ANTHROPIC_FAST_MODEL`, `ANTHROPIC_BASE_URL` | Model: `claude-sonnet-4-5` |
| **xAI / Grok** | `XAI_API_KEY`, `XAI_MODEL`, `XAI_FAST_MODEL`, `XAI_BASE_URL` | Model: `grok-4-fast-non-reasoning`, Base URL: `https://api.x.ai/v1` |
| **LM Studio** | `LMSTUDIO_BASE_URL`, `LMSTUDIO_API_KEY` | Model: `qwen/qwen3-4b-2507`, Base URL: `http://127.0.0.1:1234/v1` |
| **Ollama** | `OLLAMA_BASE_URL`, `OLLAMA_API_KEY` | Model: `qwen3:4b-instruct-2507-q4_K_M`, Base URL: `http://127.0.0.1:11434/v1` |

### Embedding & Vector Store Variables
| Variable | Default | Purpose |
| --- | --- | --- |
| `EMBEDDING_PROVIDER` | `AI_PROVIDER` (or `openai`) | Embedding provider: `openai`, `gemini`, `lmstudio`, `ollama`. |
| `EMBEDDING_MODEL` | *(provider default)* | Embedding model name. |
| `EMBEDDING_DIMENSIONS` | `1536` (OpenAI) / `768` (others) | Vector dimensionality. **Must match** `public.langchain_chunks.embedding` (`vector(N)`). |
| `EMBEDDING_API_KEY` | *(falls back to `AI_API_KEY` or provider key)* | Dedicated API key when embeddings use a different provider than chat. |
| `EMBEDDING_INDEX_TABLE` | `langchain_chunks` | Vector table name in the active vector database. |
| `EMBEDDING_CHUNKING_VERSION` | `v1` | Version tag folded into the embedding profile fingerprint. |
| `EMBEDDING_PROFILE_ID` | *(SHA-256 fingerprint)* | Optional explicit profile ID override. |

### Performance, Budgets & Guardrails
| Variable | Default | Purpose |
| --- | --- | --- |
| `AI_MAX_RETRIES` | `1` (local) / `3` (cloud) | Maximum retry attempts on transient model errors. |
| `LOCAL_AI_TIMEOUT_MS` | `900000` (15 min) | Request timeout for local models (`lmstudio` / `ollama`). |
| `REMOTE_AI_TIMEOUT_MS` | `120000` (2 min) | Request timeout for cloud models (falls back to `OPENAI_TIMEOUT_MS`). |
| `LOCAL_AI_MAX_OUTPUT_TOKENS` | `2048` | Max completion tokens for local models. |
| `REMOTE_AI_MAX_OUTPUT_TOKENS` | `12000` | Max completion tokens for cloud models (falls back to `OPENAI_MAX_OUTPUT_TOKENS`). |
| `LOCAL_AI_CONTEXT_TOKENS` | `8192` | Context window budget used to scale local prompt truncation (`nodes.ts`). |
| `LOCAL_AI_SECTION_INPUT_CHARACTERS` | `12000` | Per-section input character budget for small local models. |
| `CLAIM_REVIEW_BUDGET_USD` | `5` | Hard per-run USD ceiling for semantic claim verification. |
| `CLAIM_REVIEW_CONCURRENCY` | `1` (local) / `3` (cloud) | Max parallel `claimReviewBatch` calls per wave (capped at `6`). |
| `AI_GUARDRAIL_POLICY` | `disabled` | Set `"baseline-v1"` to enable secret-leak blocking and prompt-injection review (`src/lib/ai/guardrails.ts`). |

---

## 6. Step-by-Step: Changing Embedding Dimensions

PostgreSQL `pgvector` enforces a fixed column width (`vector(768)` or `vector(1536)`) on `public.langchain_chunks.embedding`. Additionally, vectors produced by different embedding models are **not** comparable even if they share the same dimension.

Choose **Option A** if you want to keep multiple embedding spaces side-by-side (recommended), or **Option B** if you only use one database locally.

### Option A: Dedicated Vector Database per Dimension (Recommended — Zero Data Loss)
Accounts, proposals, LangGraph checkpoints, commercials, and observability **always stay in `DATABASE_URL`**. Only `langchain_chunks` lives in the dedicated vector DB.

1. **Create the dedicated vector database** (example: 768-dim for Gemini):
   ```bash
   createdb ai_app_gemini_vec
   ```
2. **Initialize the `langchain_chunks` table with the target dimension:**
   - For **768 dimensions** (Gemini `gemini-embedding-001` or local `nomic-embed-text`):
     ```bash
     psql "postgresql://postgres:postgres@localhost:5432/ai_app_gemini_vec" -f db/vector_store_768.sql
     ```
   - For **1536 dimensions** (OpenAI `text-embedding-3-small`, or Gemini with `GEMINI_EMBEDDING_DIMENSIONS="1536"`):
     Run the same SQL as `db/vector_store_768.sql` with `vector(1536)`:
     ```sql
     CREATE EXTENSION IF NOT EXISTS vector;
     CREATE EXTENSION IF NOT EXISTS pgcrypto;

     CREATE TABLE IF NOT EXISTS public.langchain_chunks (
         id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
         text text NOT NULL,
         embedding vector(1536),
         metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
         created_at timestamptz DEFAULT now()
     );

     CREATE INDEX IF NOT EXISTS langchain_chunks_hnsw_idx
         ON public.langchain_chunks USING hnsw (embedding vector_cosine_ops);
     CREATE INDEX IF NOT EXISTS langchain_chunks_metadata_gin_idx
         ON public.langchain_chunks USING gin (metadata);
     ```
3. **Point `.env.local` to the new vector DB:**
   ```bash
   GEMINI_VECTOR_DATABASE_URL="postgresql://postgres:postgres@localhost:5432/ai_app_gemini_vec"
   GEMINI_EMBEDDING_DIMENSIONS="768" # optional; defaults to 768
   # Or for OpenAI:
   # OPENAI_VECTOR_DATABASE_URL="postgresql://postgres:postgres@localhost:5432/ai_app_openai_vec"
   ```
4. **Stage the full profile in Admin → AI Configuration** (`Gemini full profile` or `OpenAI full profile`). The server live-checks `public.langchain_chunks.embedding` to confirm the column matches `vector(<N>)`.
5. **Restart both the web app and `npm run worker`**, then **re-ingest** your source documents into the new vector store.

### Option B: Changing Dimensions In-Place on `DATABASE_URL` (`"configured"` Mode)
Use this if you run a single database locally and don't need to preserve old vectors.

1. **Stop** the Next.js server and `npm run worker`.
2. **Ensure `.runtime/ai-profile.json` is not overriding `.env.local`** (delete `.runtime/ai-profile.json` or set `"selection": "configured"`).
3. **Clear old vectors and alter the column width** (replace `768` with your target dimension, e.g., `1536`):
   ```sql
   TRUNCATE TABLE public.langchain_chunks;
   DROP INDEX IF EXISTS public.langchain_chunks_hnsw_idx;
   ALTER TABLE public.langchain_chunks ALTER COLUMN embedding TYPE vector(768);
   CREATE INDEX langchain_chunks_hnsw_idx
       ON public.langchain_chunks USING hnsw (embedding vector_cosine_ops);
   ```
4. **Update `.env.local`** with the matching `EMBEDDING_PROVIDER`, `EMBEDDING_MODEL`, and `EMBEDDING_DIMENSIONS`.
5. **Restart** the Next.js server and `npm run worker`, then **re-ingest** your source documents.

---

## 7. Admin UI Multi-Provider Switching

To enable one-click switching on **Admin → AI Configuration** without editing `.env.local`:
1. Set the provider-specific API keys (`GEMINI_API_KEY`, `OPENAI_API_KEY`) and optional dedicated vector DB URLs (`GEMINI_VECTOR_DATABASE_URL`, `OPENAI_VECTOR_DATABASE_URL`) in `.env.local`.
2. In the UI, choose one of the 5 profiles (`configured`, `gemini`, `gemini-full`, `openai`, `openai-full`) and click **Stage selected profile**.
3. The choice is written atomically to `.runtime/ai-profile.json`.
4. Wait until no workflow is running, then **restart both the Next.js web app and `npm run worker`**.

See [User Manual — AI Configuration & Execution Policy](USER_MANUAL.md#ai-configuration--execution-policy-aiconfigurationpage-executionpolicypanel) for UI screenshots/details and execution policy rules (`Automatic` / `Direct` / `Background`).

---

## 8. Troubleshooting Checklist

| Symptom | Cause | Fix |
| --- | --- | --- |
| Edited `.env.local`, restarted, but the old provider/model is still active | `.runtime/ai-profile.json` is set to a non-`"configured"` profile (e.g., `"gemini-full"`), overriding `.env.local`. | Delete `.runtime/ai-profile.json` (or switch to **Local full profile** in Admin UI) and restart both the web app and worker. |
| `ERROR: expected 768 dimensions, not 1536` (or vice versa) | `EMBEDDING_DIMENSIONS` does not match `public.langchain_chunks.embedding` in PostgreSQL. | Follow [Section 6](#6-step-by-step-changing-embedding-dimensions) to match the column width or switch to a dedicated vector DB. |
| `AI_LOCAL_ONLY=true requires local model and embedding providers.` | `AI_LOCAL_ONLY="true"` is set while `AI_PROVIDER` or `EMBEDDING_PROVIDER` is a cloud provider. | Set both `AI_PROVIDER` and `EMBEDDING_PROVIDER` to `lmstudio` or `ollama`, or set `AI_LOCAL_ONLY="false"`. |
| Background jobs stay `queued` and UI shows **Matching worker: Offline** | `npm run worker` was started with a different `.env.local` or before staging a new `.runtime/ai-profile.json`. | Restart `npm run worker` so its provider/model/embedding fingerprint matches the web app. |
| `AI_BASE_URL is required for AI_PROVIDER=openai_compatible.` | Selected `openai_compatible` without specifying an endpoint URL. | Set `AI_BASE_URL="http://.../v1"` in `.env.local` and restart. |
