# Product Roadmap & Current Status

**Governing Specification:** [Product Roadmap v1.1](reference/product-roadmap-v1.1.md)

---

## 1. Current Situation (What Is Built & Verified)

The repository is at **Manager-Ready Production Pilot** readiness:

| Capability Area | Status | Notes |
| --- | --- | --- |
| Multi-format ingestion (PDF, DOCX, XLSX, CSV, TXT, MD) + upload validation | **Complete** | Pre-buffer extension, size (`25 MB` default), and batch limits enforced. |
| Deterministic XLSX commercial extraction & reconciliation | **Complete** | Multi-table spreadsheet parsing; zero LLM arithmetic. |
| Hybrid RAG (`pgvector` + keyword + reranking) & source isolation | **Complete** | Per-account libraries, reversible archiving, dedicated embedding-space DB support. |
| Stateful LangGraph workflow + Postgres checkpointing + Durable Worker | **Complete** | Resumable across restarts; lease/heartbeat background execution (`npm run worker`). |
| Release 3 semantic claim verification, editorial review & spending guard | **Complete (Pilot)** | 70+ policy & frozen incident fixtures; multi-scenario verified; formal R2-vs-R3 benchmark waived for pilot. |
| Checkpoint-derived live progress visibility (M1) | **Complete** | `%`, `Section X of Y`, claim-review count, last checkpoint, model, elapsed time. |
| Watermarked internal draft vs. strict gated final DOCX export (M2) | **Complete** | `INTERNAL DRAFT — NOT FOR CLIENT DELIVERY` cross-viewer watermarks; strict `422` final gate. |
| Production pilot ops: `/api/health`, `verify:backup`, runbook (M3) | **Complete** | Zero-secret readiness probe and non-destructive `pg_dump`/`pg_restore` verifier. |

---

## 2. Governing Safety & Architectural Invariants (Roadmap v1.1)

All future releases must preserve these invariants:
- **Evidence-Grounded Claims:** Every material supplier commitment must be backed by authoritative evidence or explicitly resolved by an accountable manager.
- **Deterministic Commercials:** Financial tables and totals are always computed deterministically from verified commercial inputs.
- **Checkpoints Are Authoritative:** LangGraph PostgreSQL checkpoints are never edited manually; recovery always resumes from the last safe checkpoint.
- **Account & Tenant Isolation:** Ownership checks run before reading any proposal checkpoint, source document, or export.
- **Fail-Closed Privacy:** `AI_LOCAL_ONLY=true` refuses cloud model/embedding calls; logs and health endpoints never emit prompts, source prose, or credentials.

---

## 3. Future Goals (Post-Pilot Releases 4–10)

### Release 4 — Human Control & Collaborative Review
- Immutable revision ledger tracking every human and AI edit with actor attribution.
- Per-commitment-class authorization matrix (e.g., legal/commercial sign-off rules).
- Section and paragraph-level editing locks to support concurrent authors and managers.
- Visual before/after diffs and threaded review comments.

### Release 5 — Governed Organizational Knowledge
- Tenant-scoped, immutable published company profiles, credentials, certifications, case studies, approved standard clauses, and rate cards.
- Approval workflows and expiry enforcement for organizational evidence (permanently eliminating most recurring unapproved supplier-claim blockers).

### Release 6 — Full Enterprise Hardening
- Automated malware scanning on uploaded documents.
- Formal load, concurrency, and soak testing benchmarks.
- Configurable data retention and automated purging policies.
- Multi-region backup replication and failover automation.

### Releases 7–10 — Extended Commercial & Lifecycle Intelligence
- **Release 7 — Commercial Intelligence:** Margin analysis, scenario pricing comparisons, and commercial risk scoring.
- **Release 8 — Opportunity & Compliance Red-Team:** Automated adversarial compliance review against RFP scoring criteria.
- **Release 9 — Win/Loss Outcome Intelligence:** Structured feedback loops linking proposal patterns and review decisions to deal outcomes.
- **Release 10 — Extended Proposal Lifecycle:** Interactive client proposal portal, Q&A tracking, and Statement of Work (SOW) handover.
