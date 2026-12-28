## Summary
<!-- Describe what this PR changes and why. Link any related issue or spec. -->

## Type of Change
- [ ] Bug fix (`fix:`)
- [ ] New feature (`feat:`)
- [ ] Documentation (`docs:`)
- [ ] Chore / CI / refactoring (`chore:`)

## Verification
- [ ] `npx tsc --noEmit` passes with 0 errors
- [ ] `npm test -- --run` passes all test files
- [ ] `npm run build` succeeds (if UI, routes, or config changed)

## Product & Safety Invariants Checklist
- [ ] Deterministic commercials preserved (no LLM pricing arithmetic)
- [ ] Account/proposal ownership checks preserved (`requireUser` / `requireProposalAccess`)
- [ ] LangGraph checkpoints remain authoritative (no manual row edits)
- [ ] `AI_LOCAL_ONLY=true` fail-closed behavior preserved
- [ ] Logs and API responses contain zero prompts, source prose, or secrets
- [ ] Final DOCX export gate (`mode=final`) remains strictly gated on Manager Review approval
