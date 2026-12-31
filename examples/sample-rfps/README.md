# Anonymized Sample RFP Fixture Packs

This directory holds **100% synthetic, anonymized, MIT-licensed** sample RFP fixture packs for exercising ProposalForge end-to-end — multi-format ingestion, deterministic multi-table XLSX commercial reconciliation, hybrid RAG, Clarification Review, and semantic Claim Verification / Manager Review — without sanitizing real client documents.

Every pack is intentionally **compact and high-signal** so contributors can run full end-to-end smoke tests even against paid cloud LLM profiles at very low token cost.

## Available Sample Packs

| Pack | Domain | Files | Deliberate HITL Triggers |
| --- | --- | --- | --- |
| [`acme-cloud-migration/`](./acme-cloud-migration/) | Retail Order Management & Analytics Cloud Modernization | `sample-rfp-acme-cloud.md`, `sample-company-profile-northstar.md`, `sample-commercials-acme-cloud.xlsx` | 3 RFP ambiguities (EU data residency, legacy ERP cutover scope, support hours) + 2 supplier capability/SLA boundaries (no ISO 27701; 99.95% / 15-min P1 SLA requires VP approval). |
| [`manufacturing-telemetry/`](./manufacturing-telemetry/) | Manufacturing / hybrid IoT telemetry | `client-rfp.md`, `supplier-profile.md`, `commercials.xlsx` | Unresolved gateway ownership and retention; hardware excluded; enhanced support requires approval. |

## Contributing a New Anonymized Sample Pack

Community packs for additional industries (e.g., Healthcare, FinTech, Public Sector, Managed Services) are welcome! Follow these rules so CI validates your pack automatically:

1. **100% Synthetic & Anonymized Only:** Never include real client names, vendor names, personal contact details, real commercial rates, or confidential terms. Use clearly fictional entities and `.example` addresses; all files are contributed under the repository's [MIT License](../../LICENSE).
2. **One Folder per Scenario:** Create `examples/sample-rfps/<kebab-case-scenario>/` containing:
   - `README.md` — concise 10–15 line guide explaining how to upload the files and what Clarification / Manager Review findings to expect.
   - An anonymized client RFP (`.md`, `.txt`, `.docx`, or `.pdf`).
   - An anonymized supplier profile (`.md`, `.txt`, `.docx`, or `.pdf`) with at least one explicit capability omission or approval boundary for Claim Verification.
   - A multi-table commercial workbook (`.xlsx`) with saved calculated values for all formula cells.
3. **Keep Packs Cost-Effective:** Target ~500–900 words per prose document (~1,500–2,500 source tokens total) and keep `.xlsx` files lightweight (<100 KB) so live LLM smoke tests remain inexpensive and Git history stays clean.
4. **Update This Catalog & Run CI Checks:** Add one row to the table above and run `npx tsc --noEmit && npm test -- --run`. The Vitest fixture suite automatically discovers every folder under `examples/sample-rfps/` and validates upload rules, ingestion, XLSX multi-table extraction, and deterministic commercial reconciliation.
