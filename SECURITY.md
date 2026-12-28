# Security Policy

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Instead, report vulnerabilities privately via GitHub Security Advisories (the **Security → Report a vulnerability** tab on this repository) or by contacting the repository maintainers directly. Include:

- A clear description of the issue and affected files/routes
- Steps to reproduce or a minimal proof of concept
- Any potential impact on account isolation, session security, confidentiality, or final export gating

We aim to acknowledge reports within 48 hours and provide a remediation timeline once triaged.

## Core Security & Confidentiality Invariants

This project enforces strict security boundaries that contributors must preserve:

1. **Account & Proposal Ownership:** All proposal threads, checkpoints, source documents, and exports enforce `requireUser()` and `requireProposalAccess(...)`.
2. **Fail-Closed Local-Only Mode:** Setting `AI_LOCAL_ONLY=true` refuses any cloud model or embedding routing.
3. **Redacted Telemetry & Health Checks:** JSONL logs (`src/lib/observability/logger.ts`) and `GET /api/health` never emit prompts, source text, proposal prose, credentials, or raw database connection strings.
4. **Pre-Buffer Upload Validation:** `POST /api/ingest` and `POST /api/chat/documents/parse` enforce file extension allowlists, non-empty checks, size limits, and batch caps before buffering files into memory or writing to disk.
5. **Strict Final Export Gate:** `GET /api/proposal/[id]/export?mode=final` blocks export (`422`) until Manager Review approval and zero blocking quality/editorial findings.
