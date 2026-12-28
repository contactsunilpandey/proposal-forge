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
- **Active Proposal Threads:** Lists your active proposal workflows with their current status badge. You can hide/remove obsolete threads from the sidebar (`ThreadActionDialog`) without destroying audit records.
- **Account Menu:** Change password (`/change-password`) or sign out.

### 2.2 Proposal Dashboard (`DashboardPage`)
Your landing screen after login:
- Displays all proposals you own or have been assigned to, along with their workflow stage, last updated timestamp, and quick actions.
- **Share / Access (`ProposalAccessDialog`):** Proposal owners, assigned managers, and admins can grant `viewer`, `editor`, or `manager` access to other users on a per-proposal basis.

### 2.3 Source Library (`ApplicationPages`)
Where you manage the evidence that grounds your proposals:
- **Supported Formats:** `.pdf`, `.docx`, `.doc`, `.xlsx`, `.xls`, `.csv`, `.txt`, `.md`.
- **Upload Limits:** Enforced before buffering — default max **25 MB per file** and **20 files per request** (configurable via `MAX_UPLOAD_FILE_BYTES` / `MAX_UPLOAD_FILES_PER_REQUEST`).
- **Document Types:** Tag uploaded sources as client RFP/brief, supplier capability profile, historical proposal, or commercial workbook (`.xlsx`).
- **Reversible Archiving:** Archive outdated sources so they are excluded from vector retrieval while remaining auditable; restore them anytime.

### 2.4 New Proposal Setup Wizard (`ProposalSetupWizard`)
Starts a new governed proposal thread:
- Capture proposal title, client name, supplier name, version, and target scope notes.
- Select which uploaded source documents and commercial Excel workbooks belong to this proposal.
- Submitting creates a PostgreSQL-backed LangGraph thread and kicks off requirement extraction and gap analysis.

### 2.5 Live Proposal Workspace (`ProposalApp`)
Once a proposal is open, the workspace provides four key live views:

1. **Live Progress Bar (`WorkflowProgressBar`):**
   - Displays a **checkpoint-derived percentage (`0%–100%`)** — never estimated from elapsed time, so it stays accurate across worker restarts and browser refreshes.
   - Shows the current stage label, **section counter** (`Section X of Y`) during drafting, **claim-review counter** (`reviewed / total`) during verification, **last safe persisted checkpoint**, **active AI model**, and an informational **elapsed timer**.
   - Reaches **`95%`** when paused at **Manager Review**, and reaches **`100%`** only after explicit manager approval and final export readiness.
2. **Workflow Stages & Usage (`WorkflowStagesPanel`, `WorkflowUsagePanel`):**
   - Shows completed vs. active workflow stages and per-proposal token/cost telemetry drawn from `llm_usage_events`.
3. **Chat Transcript (`ChatTranscript`):**
   - Interactive Q&A grounded in the proposal's isolated sources (always runs directly for fast responsiveness).
4. **Generated Proposal Document (`ProposalDocument`):**
   - Renders every drafted section with inline tables, an outline search filter, per-section copy buttons, PDF preview/download, and the primary DOCX download button:
     - Before approval: **"Download internal draft DOCX"** (`-INTERNAL-DRAFT.docx`, watermarked).
     - After approval: **"Download final DOCX"** (`-FINAL.docx`, clean client-ready).

### 2.6 Clarification Review (`ClarificationReview`)
The **first Human-in-the-Loop interrupt gate** (runs after requirement & gap extraction, before full section drafting):
- Lists ambiguous RFP questions (`CQ-001`, …) and detected scope/commercial gaps.
- For each gap, choose a safe handling strategy (`provide_answer`, `proceed_with_assumption`, `include_as_risk`, `resolve_during_discovery`, `ask_client`, or `no_action`) and enter source-grounded guidance.
- Click **Save** to persist partial progress safely, or **Submit & Continue** to resume the LangGraph workflow into full proposal drafting.

### 2.7 Manager Review (`ManagerReview`)
The **second Human-in-the-Loop interrupt gate** (runs after drafting, semantic claim verification, and editorial review):

- **Top Action Bar:**
  - **Download internal draft DOCX:** Immediately downloads a watermarked `INTERNAL DRAFT — NOT FOR CLIENT DELIVERY` Word file directly from Manager Review for offline reading or team markup (does not alter any review state).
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
- **AI Configuration (`AiConfigurationPage`, `ExecutionPolicyPanel`):**
  - Switch between configured AI profiles (e.g., OpenAI, Gemini, LM Studio, Ollama) and set the workflow execution policy (**Automatic**, **Direct**, or **Background**).
  - Background mode requires an online worker (`npm run worker`) matching the active provider/model/embedding profile.
- **User Administration (`UserAdminPage`):**
  - Create new users, assign roles (`author`, `manager`, `admin`), disable/enable accounts, and trigger password resets.

---

## 3. End-to-End Workflow & Expected Outputs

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

- **"Final export blocked until Manager Review approval" (`422`):** Expected safety behavior. Open **Manager Review**, resolve all blocking items in *Submission quality* and *Writing improvements*, and approve. Use **Download internal draft DOCX** if you only need an offline review copy.
- **Background job stays queued:** Ensure `npm run worker` is running with the same active AI profile as the web app (check **AI Configuration** and worker terminal logs).
- **Upload rejected (`400` / `413`):** Confirm the file uses an allowed extension (`.pdf`, `.docx`, `.doc`, `.xlsx`, `.xls`, `.csv`, `.txt`, `.md`), is non-empty, and is under `MAX_UPLOAD_FILE_BYTES` (default `25 MB`).
- **Health check returns `503 degraded`:** Check `GET /api/health` JSON output (`checks.database` and `checks.schema.missingTables`) to see whether PostgreSQL is unreachable or a migration is missing.
