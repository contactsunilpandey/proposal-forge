<!-- BEGIN:nextjs-agent-rules -->
# Next.js 16 Project Notes

This repository uses Next.js 16 (App Router + Turbopack). APIs, conventions, and file structure may differ from older Next.js versions. Read the relevant guide in `node_modules/next/dist/docs/` before modifying Next.js-specific code, and heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Repository Guidelines & Invariants

- **Governing Roadmap & Architecture:** Follow [docs/ROADMAP.md](docs/ROADMAP.md), [docs/reference/product-roadmap-v1.1.md](docs/reference/product-roadmap-v1.1.md), and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- **Branching & Commits:** Never commit directly to `main`. Create a descriptive `feature/*`, `fix/*`, `docs/*`, or `chore/*` branch and use atomic Conventional Commits.
- **Documentation Hygiene (Spec → Plan → Execute):** `docs/` is strictly for living, current-state documentation.
  - Never commit temporary feature specs, task checklists, or implementation plans into `docs/`.
  - Keep feature specs in GitHub Issues (using `.github/ISSUE_TEMPLATE/feature_spec.yml`) and implementation plans in ephemeral agent artifacts or PR descriptions.
  - Update existing `docs/*.md` files in-place in the same PR only when shipped behavior, architecture, or schema changes.
- **Core Product Invariants:**
  - Preserve deterministic commercials, PostgreSQL checkpoint/HITL behavior, multi-format ingestion, XLSX multi-table support, watermarked draft vs. gated final DOCX export, and redacted logging.
  - Never manually edit LangGraph checkpoint rows in PostgreSQL.
  - Always enforce account and proposal ownership (`requireUser` / `requireProposalAccess`) before reading checkpoints, sources, or exports.
  - `AI_LOCAL_ONLY=true` must fail closed against cloud/paid model routing.
  - Avoid unnecessary paid model calls during development and testing; verify changes with `npx tsc --noEmit` and `npm test -- --run`.
  - Do not claim roadmap acceptance criteria are met merely because unit tests pass.
