## Linked Spec / Issue
<!-- Auto-closes the spec issue on merge to main, e.g. Closes #42 (or N/A for trivial changes) -->
Closes #

## Summary
<!-- Describe what this PR changes, why, and a brief summary of the implementation plan. -->

## Type of Change
- [ ] Bug fix (`fix:`)
- [ ] New feature (`feat:`)
- [ ] Documentation (`docs:`)
- [ ] Chore / CI / refactoring (`chore:`)

## Verification
- [ ] `npx tsc --noEmit` passes with 0 errors
- [ ] `npm test -- --run` passes all test files
- [ ] `npm run build` succeeds (if UI, routes, or config changed)

## Documentation Hygiene
- [ ] Updated relevant existing `docs/*.md` files in-place if shipped behavior/schema changed (or N/A)
- [ ] No temporary feature specs, task checklists, or implementation plans committed into `docs/`

## Product & Safety Invariants Checklist
- [ ] Deterministic commercials preserved (no LLM pricing arithmetic)
- [ ] Account/proposal ownership checks preserved (`requireUser` / `requireProposalAccess`)
- [ ] LangGraph checkpoints remain authoritative (no manual row edits)
- [ ] `AI_LOCAL_ONLY=true` fail-closed behavior preserved
- [ ] Logs and API responses contain zero prompts, source prose, or secrets
- [ ] Final DOCX export gate (`mode=final`) remains strictly gated on Manager Review approval
