# Contributing to ProposalForge

Thank you for your interest in contributing! This project follows a disciplined, **spec-driven, test-verified** engineering workflow so that proposal quality, commercial accuracy, and data confidentiality remain rock-solid.

---

## 1. Non-Negotiable Product Invariants

Every PR must preserve these core invariants (detailed in [docs/ROADMAP.md](docs/ROADMAP.md) and [docs/reference/product-roadmap-v1.1.md](docs/reference/product-roadmap-v1.1.md)):

1. **Deterministic Commercials:** Never delegate financial arithmetic or pricing totals to an LLM. Commercial tables must be extracted and reconciled deterministically from source spreadsheets.
2. **Authoritative Checkpoints:** Never manually mutate LangGraph PostgreSQL checkpoint rows. All state transitions go through the compiled LangGraph graph or sanctioned review executors.
3. **Strict Account Isolation:** Always verify account/proposal ownership (`requireProposalAccess(...)` / `requireUser()`) before reading any checkpoint, source document, or export.
4. **Fail-Closed Local-Only Mode:** When `AI_LOCAL_ONLY=true`, the runtime must refuse to route model or embedding calls to cloud providers.
5. **Confidentiality in Logs & Health Checks:** Never log prompts, source text, proposal prose, credentials, or raw connection URIs. Use the redacted logger (`src/lib/observability/logger.ts`).
6. **Strict Final Export Gate:** Never bypass Manager Review approval or blocking quality/editorial findings on `mode=final` DOCX exports.
7. **Evidence-Based Claims Only:** Do not weaken claim-review safety rules just to reduce blocker counts, and do not claim roadmap acceptance criteria are met merely because unit tests pass.

---

## 2. Spec-Driven Development Workflow

For non-trivial features, schema changes, or invariant-touching work, follow **Spec → Plan → Execute** while keeping `docs/` strictly for living, current-state documentation:

1. **Propose a Spec (GitHub Issue):** Open an issue using the **Feature Spec** template (`.github/ISSUE_TEMPLATE/feature_spec.yml`) describing the problem, invariants affected, API/DB/UI contracts, and acceptance criteria.
2. **Draft an Implementation Plan (Ephemeral):** Break work into verifiable phases and tests in an ephemeral coding-agent plan artifact or in the PR description — **do not commit temporary specs, task checklists, or plans into `docs/`**.
3. **Implement on a Descriptive Branch** created from `main`:
   - `feature/<short-description>` for new features
   - `fix/<short-description>` for bug fixes
   - `docs/<short-description>` for documentation updates
   - `chore/<short-description>` for build, CI, or dependency updates
4. **Use Conventional Commits:** `<type>(<scope>): <imperative summary>` (e.g., `feat(export): add internal draft watermark`). Keep commits atomic.
5. **Sync Living Docs & Open a Pull Request against `main`:** Update existing `docs/*.md` files in-place if shipped behavior or schema changed, link the spec issue with `Closes #<number>`, and include verification output.

---

## 3. Local Verification Before Opening a PR

All PRs should pass:

```bash
# Typecheck
npx tsc --noEmit

# Full Vitest suite (unit, UI, policy, and frozen incident fixtures)
npm test -- --run

# Production build check (for UI, route, or config changes)
npm run build
```

See [docs/TESTING_AND_EVALUATION.md](docs/TESTING_AND_EVALUATION.md) for details on regression fixtures and retrieval evaluation.
