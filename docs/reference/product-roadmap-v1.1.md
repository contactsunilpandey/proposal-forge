# Proposed Product Roadmap v1.1

Robust Proposal Generation System

Version 1.1 · 8 September 2026 · Governing direction for subsequent work

## Purpose and authority

Convert mixed client inputs and approved organizational knowledge into accurate, evidence-backed, commercially consistent and professionally formatted proposals, while preserving human review, workflow recovery and operational control. This is the original product objective, unchanged.

This revision preserves the direction of Releases 1–10 and corrects the boundaries exposed by Releases 2–3. Evidence validity, semantic meaning, authority and editorial quality are distinct responsibilities. A proposal must be able to describe a bounded response to the client's requirements without inventing supplier credentials or contractual obligations.

The user has instructed implementation to follow v1.1. “Proposed” describes this versioned roadmap; it does not make its guardrails optional. This Markdown source supersedes conflicting release sequencing and acceptance language in `proposal-generation-product-roadmap.docx` v1.0. Retain v1.0 unchanged as the historical reference. Earlier `app-planning-docs/phase_*` notes describe historical implementation phases, which are not interchangeable with roadmap release numbers.

The authoritative repository is `C:\research\ai-agents-rnd\ui\ai-app`. Following the user's branch correction, continue on `ui-revamp-human-review-fixes` and retain its unmerged work. Do not switch to the older `release3-human-quality-editorial-review`, create another branch, or merge to master merely to follow this roadmap. Reconfirm actual branch and status at every handoff.

The immediate milestone is the focused Release 3 evaluator remediation described in `release3-roadmap-v1.1-remediation.md`. Do not manually resolve the current 13 blockers before the policy correction is implemented and tested. Preserve them as regression fixtures. Clarifying R4+ ownership does not authorize unrelated implementation of those releases.

## Product invariants

| Invariant | Non-negotiable rule |
| --- | --- |
| Evidence | Client facts and material claims have traceable, applicable support. Requirements, proposed responses, recommendations and assumptions remain distinguishable. |
| Commercial integrity | Prices, effort, margins, taxes and totals come from deterministic calculations and reconcile across sections and exports. |
| Human control | Authoritative human replacement text is not silently rewritten. Material changes are reviewable, attributable and reversible. |
| Evaluator convergence | Each accepted automated correction reduces or preserves unresolved risk. Equivalent findings retain semantic lineage. Review terminates in resolution or explicit human escalation. |
| Workflow resilience | Retry, interruption and resume do not duplicate content, usage events, decisions or commercial records. Preserve PostgreSQL checkpoint and HITL behavior. Never manually edit LangGraph checkpoints. |
| Confidentiality | Logs and telemetry exclude prompts, proposal prose, retrieved confidential text, answers, API keys and authorization headers. Regression snapshots remain controlled internal data. |
| Quality gate | Blocking evidence, consistency, commercial, semantic or document-layout findings prevent finalization. Acknowledging a warning cannot authorize a material claim. |
| Compatibility | Protect ingestion, XLSX multi-table handling, DOCX export, existing deterministic calculations, HITL and checkpoint recovery with regression checks. |
| Replaceable AI | Model access, structured outputs and usage instrumentation remain centralized behind typed interfaces. |
| Bounded model use | Use stored inputs, mocked responses and unit checks during this work. No paid model calls. A future real-model evaluation needs separate explicit authorization. |

## Release 1 Client ready document generation

**Objective.** Produce a polished DOCX requiring no manual formatting repair before client delivery.

**Capabilities.** Populate contents; configure covers and professional styles; control heading, paragraph and table pagination; repeat table headers; prevent broken wrapping; deduplicate repeated registers; correct traceability presentation; include confidentiality, version, date and proposal identifiers; perform structural and rendered-page validation.

**Architecture.** Separate structured proposal content and its document-view model from presentation. Version branding and template configuration. Keep business rules outside the DOCX renderer so the same view can later support PDF and interactive delivery.

**Exit.** The reference proposal has no empty contents page, broken tables, orphan pages or unintended duplicate entries. Page furniture is correct and every rendered page is client-ready. Direction unchanged; this revision does not claim a new R1 completion audit.

## Release 2 Evidence and Traceability Foundation

**Objective.** Establish stable, inspectable requirements, evidence, provenance and coverage, with high-confidence deterministic blockers.

**Capabilities.** Normalize and version requirements; preserve stable IDs, aliases, exact source locations and revision/merge lineage; map requirements to sections; validate evidence existence and applicability; retain source facts separately from interpretation; produce coverage and traceability matrices. Block nonexistent evidence, unresolved mandatory requirements, deterministic numerical discrepancies against authoritative sources, invented commercial figures, commercial reconciliation errors and mechanically demonstrable contradictions. Grade findings as blocking, warning or suggestion and enforce the finalization gate.

**Boundary.** R2 establishes support and traceability, not final semantic or legal judgment. Evidence presence alone does not establish permission to make a supplier promise. Equally, a client RFP is not invalid support merely because a proposal uses future tense. R2 must not claim that keyword detection solves unsupported material claims.

**Architecture.** Version requirements independently of prose, retain source locations through export, and expose typed evidence and coverage contracts for R3 classification and R5 governed knowledge. Deterministic failures stay enforceable independently of model opinion.

**Exit.** Every mandatory requirement is addressed or explicitly resolved through a valid decision; invalid references cannot crash or pass finalization; deterministic blockers are reproducible; evidence and requirement identity survive retry and revision. This is a foundation milestone, not certification of all semantic/legal safety.

## Release 3 Proposal Intelligence and Editorial Quality

**Objective.** Generate coherent, specific proposals comparable to experienced consulting and proposal teams, with classification-aware claim evaluation and bounded review.

**Capabilities.** Preserve structured requirement analysis, solution design, delivery planning, deterministic commercials, proposal writing, critical review and executive editing. Add semantic Claim & Commitment Classification before evidence-authority evaluation. Evaluate cross-section consistency, generic and repetitive language, factual grounding, authority and material strengthening. Use structured reviewer outputs, versioned policy, benchmark scenarios and a human scoring rubric.

**Architecture.** The ordered contract is: locate atomic claim → classify meaning and attribution → compare with linked requirement/source → determine required authority → validate relevant evidence and authorization → assess risk → issue an explainable finding → apply controlled decision → revalidate and reconcile lineage. Use one policy contract across review, revalidation, readiness and final export. Classify clauses separately when one paragraph combines safe requirements with unsupported experience or obligations.

**Exit criteria.** All of the following are required:

1. Classification-aware evaluation covers every class below and retains source, policy version and reasoning. Ambiguous material meaning escalates rather than receiving automatic clearance.
2. No unsupported-claim blocker is raised for a correctly attributed, supported RFP fact/requirement or a bounded proposed response that stays within its supported scope and strength.
3. Actual unsupported material supplier, commercial, legal and credibility claims are blocked, including invented or strengthened guarantees, prices, dates, certifications and credentials. An RFP mention or “proposed” prefix does not create an exemption.
4. Authoritative HITL replacements survive revalidation, retry, resume, final preparation and export unchanged unless a human explicitly edits them. Revalidation may flag a real problem without silently changing the text.
5. Equivalent findings converge through stable claim/issue lineage; distinct obligations do not collapse because they share evidence or a requirement ID. A changed material value reopens the relevant lineage and invalidates stale approval.
6. Review cycles have persisted limits and terminate in resolution or explicit human escalation. Duplicate finding IDs and retries cannot reset or multiply the budget.
7. Executive summary, scope, delivery plan, assumptions and deterministic commercials agree; blocking cross-section contradictions are zero.
8. Quality is materially above the frozen R2 benchmark using the same inputs and rubric. Predeclare acceptance thresholds before evaluating. Proposed measurement: at least 10 points mean improvement on a 100-point human rubric, no safety regression, and no scenario more than 5 points worse. Mocked results validate the harness, not real-model writing quality.
9. The incident fixtures, paired positive/negative policy fixtures and convergence tests pass; compatibility and type checks pass; costs remain bounded and confidentiality is preserved.

R3 delivers semantic proposal safety and the minimum preservation/lineage safeguards needed for convergence. It does not require final legal-grade perfection or a complete organization-wide approvals system.

## Claim and Commitment Classification

Classify meaning, actor, attribution, modality, context and source entailment. The taxonomy is not a list of trigger words. Never implement `will => supplier commitment`, a section-title shortcut, or `proposed => allowed`.

| Class | Meaning and required support |
| --- | --- |
| Client fact or context | An attributed statement about the client's environment. Relevant `client_rfp` evidence can support it; it cannot establish supplier capability. |
| Client requirement | What the client requests, including exact quantities and conditions. Relevant `client_rfp` evidence is sufficient for accurate attribution. |
| Proposed response or bounded proposal commitment | The proposed solution's response to a supported requirement, without material strengthening or new obligations. Relevant `client_rfp` evidence can be sufficient. |
| Supplier capability | A statement of what the supplier can already do or provide. Require applicable approved capability evidence. |
| Supplier commitment | A material promise by the supplier, including performance or delivery obligations beyond a bounded response. Require applicable supplier authority and factual support. |
| Assumption or dependency | An explicit uncertainty or precondition with its owner and consequence. It cannot disguise a known false fact or an unauthorized obligation; material unresolved dependencies require a decision. |
| Exclusion | A scope boundary. An attributed RFP exclusion can be reported as a client fact; adopting or adding a contractual exclusion requires appropriate scope/contract authority. |
| Commercial commitment | Prices, rates, fees, discounts, payment dates or terms. Require deterministic commercial support and applicable approval. |
| Legal or contractual commitment | Guarantees, warranties, indemnities, liability, penalties, acceptance or similar obligations. Require applicable approved clauses or authorized decisions. |
| Credibility or experience claim | “Proven”, certifications, credentials, case studies and past delivery claims. Require current, applicable approved evidence; do not invent them from client requirements. |

Neutral narrative and unknown classification may be represented as technical states. They are not shortcuts around evaluating material claims. A sentence can contain several claim classes; one supported clause does not authorize the others.

## Evidence and authority policy

An **unsupported material claim** is a factual assertion or obligation significant to the buyer's decision, scope, performance, delivery, commercial terms or contractual position whose asserted meaning or strength lacks applicable support or required authority. The target remains zero. Correctly attributed client requirements and genuinely bounded proposal responses are supported by matching RFP evidence; accepting those is a semantic correction, not a weaker quality standard.

For a bounded proposed response, compare against the actual linked source. Preserve scope, quantities, conditions, exclusions, timing, measurement periods and modality. Do not materially strengthen or add scope, prices, dates, SLAs, guarantees, certifications, credentials or other obligations. An ID alone, word overlap, section-level reference or nearby citation is insufficient. Uncertain scope equivalence requires review.

| Statement given an RFP requirement of 99.9 percent monthly availability excluding agreed maintenance | Policy outcome with RFP evidence only |
| --- | --- |
| Northstar requires 99.9 percent monthly availability excluding agreed maintenance. | Allow as an attributed requirement. |
| The proposed architecture is designed against that 99.9 percent requirement, with the same period and maintenance condition. | Allow as a bounded proposed response. |
| We guarantee 99.9 percent availability. | Block unsupported guarantee; equal numbers do not preserve contractual meaning or conditions. |
| We guarantee 99.99 percent availability. | Block strengthened target and unsupported guarantee. |

Validate evidence existence, version, lifecycle, scope and content relevance. Then validate authority for the classified claim. The string `company`, `approved` or `commercial` in a document type does not establish that its content supports this claim. Evidence of capability does not automatically approve a price or warranty. A manager decision must be within that actor's authority and tied to the exact claim revision; it cannot make a fabricated certification true.

Before R5 exists, use explicitly approved, scoped source records and existing authorized decisions where available. If suitable authority is unavailable, block or escalate the material claim; do not infer authority from model memory or wait for R5 by allowing unsupported claims. R4 expands the governance workflow and R5 expands authoritative knowledge.

## Evaluator Convergence

For the same evidence, policy and proposal revision context, an accepted automated correction must reduce or preserve unresolved risk. Measure unresolved issues by stable claim lineage, materiality and severity, not raw QF count or a score that lets resolved low-risk items offset a newly invented guarantee. Candidate automated revisions that increase risk must not silently replace the accepted revision.

Preserve both an exact content fingerprint for stale-decision checks and a semantic issue identity for ancestry. Semantic identity follows actor, predicate/obligation, subject, requirement linkage and revision relationships. Rewording or moving a passage must not erase prior attempts. Distinct prices, credentials or guarantees sharing one evidence record must remain distinct. Changes to material values retain an explicit predecessor link while requiring fresh evaluation and approval.

Authoritative `replacementText` is content. `reviewerInstruction` is a separate request to generate content. Revalidation of replacement text is read-only with respect to that text; an actual remaining defect creates a linked finding or escalation. Do not silently shorten, paraphrase, deduplicate away, convert or regenerate it during final preparation.

Persist review budgets per issue lineage and per overall review cycle. Retain the current two-cycle bound as the starting limit, deduplicate aliases within one submission, and do not reset counts on reopen, retry or new QF IDs. At the limit or repeated non-improvement, show an explicit escalation with owner, reason, affected revision and available human actions. Escalation keeps finalization blocked while unresolved; it is not auto-authorization.

New evidence, explicit human edits or a policy revision may reveal additional real risk. Record that context change and surface the risk honestly. The invariant must never suppress a newly discovered problem to manufacture monotonic scores; reject a worsening automated edit or explicitly escalate it.

## Release 4 Human Control and Collaborative Review

**Objective.** Let proposal teams safely refine, authorize, approve and recover generated work inside the application.

**Capabilities.** Preserve section/paragraph editing, locks, targeted regeneration, before/after comparison, accept/reject controls, comments, ownership, assumption confirmation, approval stages and restoration. Explicitly own who may authorize each commitment class, delegation and limits, authoritative final replacement text, immutable revision and decision lineage, reversibility, conflict handling and legal/commercial escalation.

**Architecture.** Store immutable revisions with generated, edited, approved and superseded states. Record actor, authority scope, reason, timestamp, exact target revision, evidence versions and predecessor decision. Locks survive retries and resumes; concurrent edits use revision checks. Restoring content creates a traceable revision and does not silently revive expired authority.

**Exit.** Approved text survives retries/resumes; material changes are attributable and reversible; unauthorized actors cannot approve restricted commitments; stale decisions cannot approve changed obligations; the review lifecycle is usable in the application. R3's necessary convergence safeguards are not deferred until this release.

## Release 5 Governed Organizational Knowledge

**Objective.** Supply the authoritative, approved and current organizational knowledge used by the evaluator and generator.

**Capabilities.** Govern company profiles, supplier credentials, certifications, experience and case studies, methodologies, architectures, capabilities, team profiles, approved clauses, rate cards, risks, assumptions, exclusions and branded templates. Each has ownership, approval, applicability, validity and retirement controls.

**Architecture.** Use tenant-scoped, versioned immutable published assets, separate drafts from approvals, and enforce permission-aware retrieval. Historical proposals retain the exact versions used. Prior proposals are retrieval candidates, not automatic authority. Retired or expired assets cannot authorize new claims. Preserve extension points for vertical knowledge packs.

**Exit.** No fabricated experience or credentials; each used asset is identifiable and authorized; expired assets are blocked for new use; historical provenance is reproducible.

## Release 6 Deployment hardening

**Objective.** Operate securely and reliably under production concurrency and failure conditions.

**Capabilities.** Authentication, role authorization, tenant isolation, secure storage, durable background jobs, cancellation, timeouts, rate/concurrency limits, idempotent retries, consolidated status, upload validation, malware scanning, secret management, retention, audit trails, health checks, alerts, backups, recovery and performance tests, deployment documentation.

**Architecture.** Security is cumulative: authorization, safe storage, validation and confidentiality remain mandatory throughout R1–R5. Separate operational telemetry from proposal content and scope every state change with authorization and idempotency.

**Exit.** Concurrent workflows cannot corrupt or expose data; workers resume safely; tenant isolation passes tests; backup restoration is demonstrated; failures are actionable; rollback and recovery are documented. Direction unchanged.

## Releases 7 to 10

These remain post-production value releases. Complete the robust R1–R6 foundation while preserving typed contracts and provenance for extension.

| Release | Direction and capabilities | Outcome |
| --- | --- | --- |
| R7 Commercial intelligence | Effort estimation, governed rate cards, margin protection, pricing scenarios, sensitivity analysis, approval thresholds, payment milestones and risk warnings. | More informed commercial decisions while calculations remain deterministic. |
| R8 Opportunity and compliance intelligence | Bid/no-bid, compliance matrix, evaluation-criteria mapping, clarification management; procurement, technical, legal, finance and delivery red-team review. | Advanced specialist challenge of proposal and opportunity risk. |
| R9 Outcome intelligence | Win/loss, feedback, evaluation scores, preparation metrics, reuse effectiveness, quality trends, margin outcomes and evidence-based improvements. | Learn from proposal outcomes without losing provenance or confidentiality. |
| R10 Extended proposal lifecycle | Interactive portal, controlled amendments, acceptance tracking, SOW generation, delivery backlog and commitment handover. | Controlled continuity from proposal through delivery. |

Legal and commercial rigor strengthens progressively: R3 classifies meaning and detects unsupported material claims; R4 governs authorization and decisions; R5 supplies authoritative organizational content; R8 adds advanced specialist and context-specific review. Final legal-grade perfection is not an R3 prerequisite. R8 is not permission to defer known unsupported guarantees or contractual claims.

## Data and architecture decisions

Maintain stable IDs for tenant, opportunity, proposal, workflow, execution, requirement, evidence, section, claim and revision. Content-affecting records require version, lifecycle status, creator, approver where applicable, timestamps and predecessor links. Preserve source locations through extraction, normalization, generation, review, export and handover.

For the R3 remediation, introduce versioned claim-classification and authority-result contracts with atomic claim spans, actor, modality, material values/conditions, linked requirements, evidence versions, authority decision, confidence/uncertainty and policy version. Distinguish content fingerprints from semantic lineage and decision identity. These are proposed contracts, not existing database columns.

Add persistence through reviewed application migrations and supported LangGraph APIs. Old checkpoints must load with safe defaults; absent classification means pending evaluation, not approved. Do not run checkpointer setup or migrations as a diagnostic shortcut. No direct checkpoint edits. Keep data classification and retention explicit and confidential content outside operational telemetry.

## Production quality scorecard

| Quality dimension | Production target |
| --- | --- |
| Mandatory requirements | 100 percent addressed or explicitly resolved |
| Invalid evidence references | 0 |
| Unsupported material claims | 0 under the classification-aware definition above |
| Commercial reconciliation errors | 0 |
| Cross-section contradictions | 0 blocking issues |
| Broken or empty DOCX pages | 0 |
| Unintended duplicate register entries | 0 |
| Workflow resume | 100 percent success in tested recovery cases |
| Duplicate retry events | 0 |
| Manual formatting required | None |
| Critical security violations | 0 |

Explicit resolution of a mandatory requirement must be traceable and valid; an unsupported exclusion or an acknowledged blocker does not satisfy coverage. Production targets are unchanged. Passing existing unit tests does not establish that these targets or all R3 exits have been achieved.

## Verification and delivery sequence

Use unit tests for deterministic policy, mocked semantic outputs, migration/idempotency tests, interruption/resume/retry/concurrency checks, traceability, commercial reconciliation, document structure, authorization and tenant isolation. Any release changing export must generate a controlled proposal, render every DOCX page and inspect all pages for layout defects. Use stored or mocked content only during this task.

Proceed in order: freeze incident and baseline → implement atomic semantic classification → enforce classification-aware authority → preserve replacements and reconcile semantic lineage → enforce persisted bounded review and escalation → run incident/paired regression and compatibility checks → assess benchmark quality → hand off evidence and remaining limitations. Do not continue unrelated R4+ work or manually process the frozen blockers before the correction passes its checks.

Each release handoff records implemented capabilities, changed structures, tests, rendered document results where applicable, known limitations and next prerequisites. Roadmap edits require an explicit product decision and version history. Keep planning in this governing source and release implementation focused on its own exit criteria.

## Revision history and source record

| Version | Change |
| --- | --- |
| 1.0 | Original product and delivery roadmap, retained as `proposal-generation-product-roadmap.docx`. |
| 1.1 | Refines R2–R5 boundaries, adds semantic classification and authority policy, makes evaluator convergence explicit, updates R3 exits and freezes the 13-blocker incident. Preserves objective, R1–R10 direction and production targets. |

Inputs: complete text and tables extracted from the repository v1.0 DOCX; user instructions in this task; the referenced conversation `14-Inspect Branch And Schema`; repository inspection at `624b058`; read-only persisted incident inspection on 8 September 2026. Historical conversation suggestions are evidence of implementation lessons, not independent permission to modify state or authorize claims.
