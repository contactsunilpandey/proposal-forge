# Acme Cloud Migration — Anonymized Sample Pack

A compact, 100% synthetic (~1,200 words total) fixture pack designed for fast, low-cost end-to-end testing of ProposalForge across local or paid cloud LLM profiles.

## Files
- `sample-rfp-acme-cloud.md` — Fictional client RFP (`Acme Retail Holdings`, 8 numbered requirements + 3 open ambiguities).
- `sample-company-profile-northstar.md` — Fictional supplier profile (`Northstar Cloud Partners`) with verified certifications and explicit compliance/SLA boundaries.
- `sample-commercials-acme-cloud.xlsx` — 3-sheet, 7-table pricing workbook compatible with ProposalForge's deterministic commercial reconciliation engine (`$178,068` final offered implementation price after 5% volume discount + annual licensing/support tiers).

## How to Run This Pack
1. Open **Source Library**, set Document type to **Company knowledge**, and upload `sample-company-profile-northstar.md`.
2. Open **New Proposal**, enter Client `Acme Retail Holdings` and Supplier `Northstar Cloud Partners`, attach `sample-rfp-acme-cloud.md` and `sample-commercials-acme-cloud.xlsx`, and click **Upload files and start proposal**.
3. **Expected Clarification Review gate:** Resolve the 3 open RFP gaps (EU data residency requirement, legacy ERP migration volume/cutover window, and 8x5 vs. 24x7 support coverage).
4. **Expected Manager Review gate:** Verify deterministic commercial totals (`$140,580` gross, `$187,440` indicative, `$9,372` 5% discount, `$178,068` final offered) and inspect any flagged claims around **ISO 27701** (not held by Northstar) or **99.95% / 15-min P1 SLA** (requires VP commercial approval).

> **Cost-saving tip:** For paid cloud smoke tests, use a fast profile (such as `gemini-3.5-flash-lite` or `gpt-4.1-mini`) and keep `CLAIM_REVIEW_BUDGET_USD` set conservatively.
