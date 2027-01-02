# User Manual — ProposalForge

This manual explains every screen, panel, and action in the application, how to run a full proposal workflow from source upload to final approved DOCX export, and what outputs to expect at each stage.

---

## 1. User Roles & Access Isolation

Every user signs in with an email and password at `/login`. Access is strictly isolated by role:

| Role | What You Can See & Do |
| --- | --- |
| **`author`** | Manages an isolated personal source library (RFPs, capability docs, commercial spreadsheets), creates and drafts proposals, runs Clarification Review, downloads internal draft DOCX, and shares own proposals with collaborators/managers. |
| **`manager`** | Sees only proposals explicitly assigned or shared with them; performs **Manager Review**, resolves quality/editorial blockers, downloads watermarked internal drafts, approves final proposals, and manages proposal access assignments. |
| **`admin`** | Full visibility across accounts, plus access to **AI Configuration** (model profile & direct/background execution policy) and **User Administration** (create, enable/disable, and reset user accounts). |

> **Security Note:** Every API request verifies account and proposal ownership before reading any checkpoint, source document, or export file.

---

## 2. Interface Tour (What Every UI Portion Represents)

### 2.1 Left Navigation Sidebar (`AppSidebar`)
- **Primary Navigation:** Switch between **Dashboard**, **Source Library**, **New Proposal**, and (for admins) **AI Configuration** and **User Administration**.
- **Active Proposal Threads:** Lists your active proposal workflows. Clicking the **`…`** menu on any proposal opens **Workflow details** (copyable Proposal ID for support/logs), **Open**, **Rename**, **Remove from list** (reversible hide that preserves audit records), and **Delete permanently** (irreversible).
- **Account Menu & Preferences:** Access **Profile**, **Settings** (Dark/Light theme toggle and `14px` / `16px` / `18px` font size), password management (`/change-password`, plus `/forgot-password` and `/reset-password` from the login screen), or **Log out**.

### 2.2 Proposal Dashboard (`DashboardPage`)
Your landing screen after login:
- Displays all proposals you own or have been assigned to, along with their workflow stage, last updated timestamp, and quick actions.
- **Share / Access (`ProposalAccessDialog`):** Proposal owners, assigned managers, and admins can grant `viewer`, `editor`, or `manager` access to other users on a per-proposal basis.

### 2.3 Source Library (`ApplicationPages`)
Where you manage the evidence that grounds your proposals:
- **Supported Formats:** `.pdf`, `.docx`, `.doc`, `.xlsx`, `.xls`, `.csv`, `.txt`, `.md`.
- **Upload Limits:** Enforced before buffering — default max **25 MB per file** and **20 files per request** (configurable via `MAX_UPLOAD_FILE_BYTES` / `MAX_UPLOAD_FILES_PER_REQUEST`).
- **Document Types:** Tag uploaded sources as client RFP/brief, supplier capability profile, historical proposal, or commercial workbook (`.xlsx`).
- **Reversible Archiving & Account Scoping:** All **active** `Company knowledge` and `Historical proposal` documents in your account are eligible for RAG retrieval across every proposal you generate. If you switch clients/suppliers or run a synthetic test pack (such as Acme/Northstar), **archive** unrelated library documents first (you can restore them anytime) or test in a dedicated user account so unrelated capabilities don't bleed into retrieval.

### 2.4 New Proposal Setup Wizard (`ProposalSetupWizard`)
Starts a new governed proposal thread in three steps:
- **Step 1 (Details):** Capture client name, supplier name, optional proposal title, and version.
- **Step 2 (Instructions, optional):** Provide response tone, priorities, constraints, or sections needing special attention.
- **Step 3 (Sources):** Attach local client RFP files (`.pdf`, `.docx`, `.txt`, `.md`) and an optional commercial Excel workbook (`.xlsx` / `.xls`). Files are uploaded and indexed when you click **Upload files and start proposal**, creating a PostgreSQL-backed LangGraph thread and starting requirement extraction and gap analysis. *(Company capability profiles and historical proposals are managed separately in **Source Library**.)*

### 2.5 Live Proposal Workspace (`ProposalApp`)
Once a proposal is open, the workspace provides four key live views:

1. **Live Progress Bar (`WorkflowProgressBar`) & Safe Cancellation:**
   - Displays a **checkpoint-derived percentage (`0%–100%`)** — never estimated from elapsed time, so it stays accurate across worker restarts and browser refreshes (with an immediate indeterminate activity bar before the first checkpoint lands).
   - Shows the current stage label, **section counter** (`Section X of Y`) during drafting, **claim-review counter** (`reviewed / total`) during verification, **last safe persisted checkpoint**, **active AI model**, and an informational **elapsed timer**.
   - Reaches **`95%`** when paused at **Manager Review**, and reaches **`100%`** only after explicit manager approval and final export readiness.
   - When running via the background worker, a **Cancel safely** button appears in the workspace status bar to stop an active job cleanly without corrupting checkpoints.
2. **Workflow Stages & Usage (`WorkflowStagesPanel`, `WorkflowUsagePanel`):**
   - Shows completed vs. active workflow stages and per-proposal token/cost telemetry drawn from `llm_usage_events`.
3. **Chat Transcript (`ChatTranscript`):**
   - Interactive Q&A grounded in the proposal's isolated sources (always runs directly for fast responsiveness). **Proposal Chat unlocks only after final Manager Review approval and workflow completion.**
4. **Generated Proposal Document (`ProposalDocument`):**
   - Renders every drafted section with inline tables, an outline search filter, per-section copy buttons, PDF preview/download, and the primary DOCX download button:
     - Before approval: **"Download internal draft DOCX"** (`-INTERNAL-DRAFT.docx`, watermarked).
     - After approval: **"Download final DOCX"** (`-FINAL.docx`, clean client-ready).

### 2.6 Clarification Review (`ClarificationReview`)
The **first Human-in-the-Loop interrupt gate** (runs after requirement & gap extraction, before full section drafting):
- Lists ambiguous RFP questions (`CQ-001`, …) and detected scope/commercial gaps.
- For each gap, choose a safe handling strategy (`provide_answer`, `proceed_with_assumption`, `include_as_risk`, `resolve_during_discovery`, `ask_client`, or `no_action`) and enter source-grounded guidance.
- **Two-Step Save & Resume Safety:**
  1. Click **Save progress & return** (or press `Ctrl+S` / `Cmd+S`) to save partial answers without resuming. Navigating away with unsaved edits triggers a **Keep your unfinished work?** confirmation prompt.
  2. Click **Submit answers** to validate and record your responses while keeping the workflow paused.
  3. On the workspace summary card, click **Proceed to proposal generation** to resume the LangGraph workflow into full proposal drafting.

### 2.7 Manager Review (`ManagerReview`)
The **second Human-in-the-Loop interrupt gate** (runs after drafting, semantic claim verification, and editorial review):

- **Top Action Bar:**
  - **Download internal draft DOCX:** Immediately downloads a watermarked `INTERNAL DRAFT — NOT FOR CLIENT DELIVERY` Word file directly from Manager Review for offline reading or team markup (does not alter any review state).
  - **Review package export (`ReviewExportButton`):** Generates a copyable review package summarizing open findings and context for offline/external review workflows.
  - **Revalidate saved proposal:** Re-runs semantic claim verification and editorial checks against the current saved draft (prompts for confirmation when using a paid cloud API).
- **Six Review Tabs:**
  1. **Submission quality:** Grouped quality and claim-verification findings (e.g., `unsupported_claim`, `dependency_decision_required`, `approval_required`) with search and reason filters, exact offending excerpts, cited evidence IDs, and decision controls (`revise` with final client-facing replacement text, `remove_claim`, `acknowledge_warning`).
  2. **Requirement coverage:** Every normalized RFP requirement mapped to proposal sections, showing whether it is `addressed`, `excluded`, or `unresolved` and whether it has supplier evidence.
  3. **Writing improvements (`EditorialFindings`):** Duplicate passages, tone/clarity issues, and structural writing checks with per-passage edit targets.
  4. **Section instructions:** Targeted section-level revision instructions.
  5. **Decision history:** Audit trail of applied manager decisions.
  6. **Release readiness (`Release3ReadinessPanel`):** Live evaluator diagnostics and policy-readiness status.
- **Applying Decisions & Approving:** Stage decisions across tabs, click **Apply decisions** (persisted via LangGraph checkpoint), and once all blocking quality and editorial findings are resolved, click **Approve & Finalize** to unlock the clean client-ready `FINAL.docx`.

### 2.8 Admin Screens

#### AI Configuration & Execution Policy (`AiConfigurationPage`, `ExecutionPolicyPanel`)
Accessible only to **`admin`** accounts. Settings on this screen apply **server-wide to every account**; proposal ownership, sharing permissions, and primary database records (users, proposals, LangGraph checkpoints) are never altered when switching profiles.

##### 1. Server AI Profiles
Admins can choose from five server profiles. Unavailable options are disabled automatically with inline status messages explaining which server environment variable or vector database check is missing:

| Profile Option | Chat / Evaluation | Embeddings | Vector Store | Prerequisites |
| --- | --- | --- | --- | --- |
| **Local full profile** (`configured`) | Configured local model (Ollama / LM Studio) | Local embeddings | Primary DB (`DATABASE_URL`, 768-dim) | Always available (default) |
| **Gemini chat + local embeddings** (`gemini`) | Gemini chat & evaluation | Local embeddings (e.g., Nomic) | Primary DB (`DATABASE_URL`) | `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) |
| **Gemini full profile** (`gemini-full`) | Gemini chat & evaluation | `gemini-embedding-001` | Dedicated `GEMINI_VECTOR_DATABASE_URL` (`GEMINI_EMBEDDING_DIMENSIONS`, default `768`) | `GEMINI_API_KEY` + compatible `vector(N)` column on `public.langchain_chunks` |
| **OpenAI chat + local embeddings** (`openai`) | OpenAI chat & evaluation | Local embeddings (e.g., Nomic) | Primary DB (`DATABASE_URL`) | `OPENAI_API_KEY` |
| **OpenAI full profile** (`openai-full`) | OpenAI chat & evaluation | `text-embedding-3-small` | Dedicated `OPENAI_VECTOR_DATABASE_URL` (`1536`-dim) | `OPENAI_API_KEY` + compatible `vector(1536)` column on `public.langchain_chunks` |

- **Live Vector Database Compatibility Check:** When the page loads (and again when staging), the server inspects `public.langchain_chunks.embedding` in the assigned vector database to verify the `pgvector` dimension matches.
- **Source Re-Ingestion Rule:** When switching to a full cloud profile (`gemini-full` or `openai-full`) backed by a separate vector database, source documents must be ingested into that vector profile before retrieval can use them.
- **Currently Active Profile Card:** Displays the live running **Provider**, **Model**, **Embeddings** (`provider · model · dimensions`), and **Cost mode** (`Local only` vs. `Paid provider enabled`).
- **Staged Activation & Restart Flow:**
  1. Selecting any paid cloud profile prompts for explicit confirmation because it enables paid API calls for all users.
  2. Clicking **Stage selected profile** writes the selection atomically to `.runtime/ai-profile.json` without interrupting in-flight requests.
  3. Wait until no workflow is running, then **restart both the Next.js web application and `npm run worker`** so both processes boot with the newly staged profile.
  4. For `.env.local` vs. `.runtime/ai-profile.json` precedence, generic `AI_*` setup, and step-by-step embedding dimension changes, see [AI, Model & Embedding Configuration Guide](AI_CONFIGURATION.md).

##### 2. Workflow Execution Policy (`ExecutionPolicyPanel`)
Controls how **substantial workflow operations** (proposal generation, section drafting, claim verification, manager review re-runs) execute. **Live chat and lightweight lookups always remain direct** for low-latency responsiveness.

| Policy | Behavior |
| --- | --- |
| **Automatic** | Local providers run via durable background jobs (`workflow_jobs`); paid cloud providers run directly inside the web request. |
| **Direct** | Runs substantial workflow operations directly inside the web request. |
| **Background** | Queues substantial workflow operations for the durable background worker (`npm run worker`). |

- **Live Worker & Queue Status:** Shows **Effective mode** (`direct` or `background`), **Matching worker** (`Online (N)` when at least one worker with the exact matching provider/model/embedding profile has reported a heartbeat within the last 30 seconds, otherwise `Offline`), and current **Jobs** (`running` and `queued` counts).
- **Safety Guards (preventing orphaned jobs):**
  - You cannot change the execution policy while any background job is `queued` or `running` (`409` conflict — wait for completion or cancel active jobs first).
  - You cannot enable a policy whose effective mode is `background` unless a **matching** worker is online.
  - Unlike AI profile changes, execution policy updates take effect **immediately for new operations** (no app restart required) and are recorded in `workflow_audit_events`.

#### User Administration (`UserAdminPage`)
- Create new users, assign roles (`author`, `manager`, `admin`), disable/enable accounts, and trigger password resets.

---

## 3. End-to-End Workflow & Expected Outputs

> **First time trying ProposalForge?** Use the compact, 100% synthetic fixture pack in [`examples/sample-rfps/acme-cloud-migration/`](../examples/sample-rfps/acme-cloud-migration/) (catalog & contributor guide in [`examples/sample-rfps/README.md`](../examples/sample-rfps/README.md)) to test ingestion, deterministic XLSX reconciliation, Clarification Review, and Manager Review at low token cost.

| Step | What You Do | What the System Does | Expected Output |
| --- | --- | --- | --- |
| **1. Upload Sources** | Upload the client RFP (`.pdf`/`.docx`), capability profile, and commercial workbook (`.xlsx`) in **Source Library**. | Validates extension/size, stores original, parses text & multi-table spreadsheets, chunks, and indexes vectors in `pgvector`. | Confirmation with chunk/table/vector counts; sources visible in your isolated library. |
| **2. Start Proposal** | Complete **Proposal Setup Wizard** and click **Generate**. | Extracts normalized requirements, reconciles commercial sheets deterministically, and identifies gaps. | Workflow pauses at **Clarification Review** (progress bar shows checkpointed stage). |
| **3. Clarification Review** | Answer clarification questions and select handling for each gap; click **Continue**. | Drafts structured proposal sections grounded in retrieved evidence + deterministic commercial tables, then runs semantic claim verification & editorial review. | Progress advances section-by-section (`Section X of Y`) and pauses at **Manager Review (`95%`)**. |
| **4. Offline Markup (Optional)** | Click **Download internal draft DOCX** in Manager Review or Proposal Document. | Packs a Word document from the current checkpoint with red/rose headers, footers, cover banner, and open blocker counts. | `proposal-<id>-INTERNAL-DRAFT.docx` clearly marked `INTERNAL DRAFT — NOT FOR CLIENT DELIVERY`. |
| **5. Manager Review & Approval** | Resolve blocking quality, coverage, and editorial findings; click **Apply**, then **Approve**. | Persists authoritative human edits (never overwritten silently), re-checks gates, and marks `managerApproved = true`. | Workflow reaches **`100%` (Completed)** and unlocks final export. |
| **6. Final Client Export** | Click **Download final DOCX** in Proposal Document. | Verifies `managerApproved === true` and zero blocking findings (`422` otherwise); generates clean client-facing Word file. | `proposal-<id>-FINAL.docx` with cover page, Document Control (`For client review`), Contents, structured sections, Requirement Coverage Matrix, and Evidence Register — zero draft watermarks. |

---

## 4. Common Troubleshooting

- **Proposal shows "Needs repair" on Dashboard (transient `503` / `429` / timeout / output-limit error):** When a provider call fails (for example, Gemini `503 Service Unavailable` under high demand, rate limits, timeouts, or a worker restart), the workflow stops safely at its last PostgreSQL checkpoint — your uploaded sources, clarification answers, and any already-generated sections are preserved. Open the proposal and click **Retry from checkpoint** in the recovery banner to resume from the exact failed step. If a model remains overloaded, an admin can switch models/profiles (or raise `AI_MAX_RETRIES` in `.env.local`), restart the app/worker, and then click **Retry from checkpoint**.
- **"Final export blocked until Manager Review approval" (`422`):** Expected safety behavior. Open **Manager Review**, resolve all blocking items in *Submission quality* and *Writing improvements*, submit decisions, and click **Approve & complete**. Use **Download internal draft DOCX** if you only need an offline review copy.
- **Background job stays queued:** Ensure `npm run worker` is running with the same active AI profile as the web app (check **AI Configuration** and worker terminal logs). Use **Cancel safely** in the workspace banner if you need to abort a stuck run cleanly.
- **Upload rejected (`400` / `413`):** Confirm the file uses an allowed extension (`.pdf`, `.docx`, `.doc`, `.xlsx`, `.xls`, `.csv`, `.txt`, `.md`), is non-empty, and is under `MAX_UPLOAD_FILE_BYTES` (default `25 MB`).
- **Health check returns `503 degraded`:** Check `GET /api/health` JSON output (`checks.database` and `checks.schema.missingTables`) to see whether PostgreSQL is unreachable or a migration is missing.
