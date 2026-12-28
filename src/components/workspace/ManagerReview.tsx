"use client";
import { useEffect, useMemo, useState } from "react";
import { EditorialFindings } from "@/components/chat/EditorialFindings";
import { ReviewNavigator } from "./ReviewNavigator";
import { canonical, type ReviewDraft } from "@/lib/workflow/review-draft";
import type { useProposalWorkflow } from "@/components/chat/useProposalWorkflow";
import { Dialog } from "./Dialog";
import { AiReviewAutofill } from "./AiReviewAutofill";
import { ReviewExportButton } from "./ReviewExportButton";
import { managerReviewPackage } from "@/lib/workflow/review-export";
import { managerQualityFindings, groupManagerFindings } from "@/lib/proposal/quality-actions";
import { suggestRequirementLocations } from "@/lib/proposal/requirement-mapping";
import { EvaluatorDiagnostics } from "./EvaluatorDiagnostics";
import { Release3ReadinessPanel } from "./Release3ReadinessPanel";
type Workflow = ReturnType<typeof useProposalWorkflow>;
export function ManagerReview({
  workflow: w,
  draft,
  onChange,
  run,
  busy = false,
  readOnly = false,
}: {
  workflow: Workflow;
  draft: ReviewDraft;
  onChange: (d: ReviewDraft) => void;
  run: (action: string, payload: object) => Promise<boolean>;
  busy?: boolean;
  readOnly?: boolean;
}) {
  const [help, setHelp] = useState(false);
  const [batchStatus, setBatchStatus] = useState<"idle" | "applying" | "applied">("idle");
  const [findingSearch, setFindingSearch] = useState("");
  const [reasonFilter, setReasonFilter] = useState("all");
  const [runtime, setRuntime] = useState<{ provider: string; model: string; localOnly: boolean }>();
  const [downloadingDraft, setDownloadingDraft] = useState(false);
  const [draftDownloadError, setDraftDownloadError] = useState("");
  useEffect(() => {
    let active = true;
    fetch("/api/runtime-profile").then(async response => {
      if (!response.ok) return;
      const profile = await response.json();
      if (active) setRuntime(profile);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  const tab = draft.managerTab;
  const findings = managerQualityFindings(w.qualityReport),
    coverage = w.qualityReport?.coverage || [];
  const groups = groupManagerFindings(w.qualityReport);
  const reasons = [...new Set(findings.map(finding => finding.reasonCode).filter(Boolean))].sort();
  const visibleGroups = groups.filter(group => group.findings.some(finding => {
    const matchesReason = reasonFilter === "all" || finding.reasonCode === reasonFilter;
    const query = findingSearch.trim().toLowerCase();
    const matchesSearch = !query || [finding.message, finding.offendingExcerpt, finding.evidenceRejectionReason, finding.reasonCode, ...finding.requirementIds, ...finding.evidenceIds, ...finding.sectionKeys].filter(Boolean).join(" ").toLowerCase().includes(query);
    return matchesReason && matchesSearch;
  }));
  const items =
    tab === "quality"
      ? visibleGroups.map(g => ({ id: g.findings[0].id, label: `${g.findings[0].message}${g.findings.length > 1 ? ` (${g.findings.length} occurrences)` : ''}`, done: false }))
      : tab === "coverage"
        ? coverage.map((r) => ({
            id: r.requirementId,
            label: r.statement,
            done: r.resolution === "addressed",
          }))
        : [];
  const selectedGroup = groups.find(g=>g.findings.some(f=>f.id===draft.position));
  const selected = items.find((x) => x.id === (tab === 'quality' ? selectedGroup?.findings[0].id ?? draft.position : draft.position)) || items[0],
    finding = findings.find((f) => f.id === (tab === 'quality' && selectedGroup ? draft.position : selected?.id)),
    row = coverage.find((r) => r.requirementId === selected?.id);
  const occurrences = groups.find(g=>g.findings.some(f=>f.id===finding?.id))?.findings ?? [];
  const mappingCandidates = row ? suggestRequirementLocations(row, w.proposalDraft || {}) : [];
  const decision = finding
    ? draft.quality[finding.id] || { action: "unresolved" as const, note: "" }
    : undefined;
  const classifierResolutionMode = w.qualityReport?.semanticReviewStatus?.status === "needs_human_review";
  const mappingChangeCount = new Set([
    ...Object.keys(draft.mappings),
    ...Object.keys(w.requirementSectionOverrides || {}),
  ]).size
    ? [
        ...new Set([
          ...Object.keys(draft.mappings),
          ...Object.keys(w.requirementSectionOverrides || {}),
        ]),
      ].filter(
        (id) =>
          canonical(draft.mappings[id]) !==
          canonical(w.requirementSectionOverrides?.[id]),
      ).length
    : 0;
  const pendingQualityEntries = Object.entries(draft.quality).filter(
    ([id, value]) => value.action !== "unresolved" && canonical(value) !== canonical(w.qualityFindingResolutions?.[id]),
  );
  const pendingQualityDecisions = pendingQualityEntries.length;
  const revalidateWithPaidApiConfirmation = () => {
    if (runtime?.localOnly !== true && !window.confirm(`Revalidate will call ${runtime ? `${runtime.provider} (${runtime.model})` : "the configured paid model API"}. Token charges depend on the remaining passages and bounded retries. Continue?`)) return;
    void run("REVALIDATE_QUALITY", {});
  };
  const downloadInternalDraftDocx = async () => {
    if (!w.proposalId || downloadingDraft) return;
    setDownloadingDraft(true);
    setDraftDownloadError("");
    try {
      const response = await fetch(`/api/proposal/${encodeURIComponent(w.proposalId)}/export?mode=draft`);
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Could not prepare the internal draft Word document.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `proposal-${w.proposalId}-INTERNAL-DRAFT.docx`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setDraftDownloadError(error instanceof Error ? error.message : "Could not download the internal draft.");
    } finally {
      setDownloadingDraft(false);
    }
  };
  const evidenceById = useMemo(() => new Map(Object.values(w.proposalDraft || {}).flatMap(section => section.evidence || []).map(evidence => [evidence.sourceId, evidence])), [w.proposalDraft]);
  const applyQualityDecisions = async () => {
    setBatchStatus("applying");
    const applied = await run("APPLY_QUALITY_RESOLUTIONS", {
      qualityFindingResolutions: Object.fromEntries(pendingQualityEntries),
      managerFeedback: {},
    });
    setBatchStatus(applied ? "applied" : "idle");
  };
  const autoFillDevelopmentReview = () => {
    onChange({
      ...draft,
      quality: {
        ...draft.quality,
        ...Object.fromEntries(findings.map((item) => [item.id, {
          action: item.severity !== "blocking"
            ? "acknowledge_warning" as const
            : item.code === "unsupported_claim"
              ? "remove_claim" as const
              : "revise" as const,
          note: item.severity !== "blocking"
            ? "Reviewed and accepted as-is because the wording remains appropriately qualified."
            : item.code === "unsupported_claim"
              ? "Remove the unsupported commitment while retaining any source-grounded client requirement."
              : "Revise using only cited authoritative evidence; do not invent facts or commitments.",
          findingFingerprint: item.fingerprint,
        }])),
      },
      mappings: {
        ...draft.mappings,
        ...Object.fromEntries(coverage.filter((item) => item.proposalSectionKeys.length > 0).map((item) => [item.requirementId, {
          sectionKey: item.proposalSectionKeys[0],
          resolution: "addressed" as const,
        }])),
      },
    });
    setBatchStatus("idle");
  };
  return (
    <>
      <h2>Manager review</h2>
      {!readOnly && <div className="mapping-action-bar">
        <div><strong>Revalidate the current proposal</strong><span>{runtime?.localOnly ? `Uses local ${runtime.provider} · ${runtime.model}; no provider charge.` : `Calls ${runtime ? `${runtime.provider} · ${runtime.model}` : "the configured paid model API"}. Charges depend on passage size and bounded retries.`} Partial claim results are withheld from manager decisions.</span></div>
        <div className="ui-row">
          {w.proposalId && w.proposalDraft && (
            <button type="button" disabled={downloadingDraft} aria-busy={downloadingDraft} onClick={downloadInternalDraftDocx}>
              {downloadingDraft ? "Preparing draft DOCX…" : "Download internal draft DOCX"}
            </button>
          )}
          <button type="button" disabled={busy || w.isRunningWorkflow} aria-busy={busy || w.isRunningWorkflow} onClick={revalidateWithPaidApiConfirmation}>{busy || w.isRunningWorkflow ? "Revalidating…" : "Revalidate saved proposal"}</button>
        </div>
      </div>}
      {draftDownloadError && <p role="alert" className="global-error">{draftDownloadError}</p>}
      <EvaluatorDiagnostics report={w.qualityReport} />
      {w.qualityReport?.policyVersion !== "roadmap-v1.1" && <p role="status">These are historical findings. Revalidate before resolving them.</p>}
      <p className="ui-muted">
        Review decisions alongside the affected proposal content.
      </p>
      {w.qualityReport?.semanticReviewStatus?.status === "failed" && (
        <section className="global-error" role="status">
          <strong>Submission quality review is incomplete</strong>
          <p>{w.qualityReport.semanticReviewStatus.message}</p>
          <p>{groups.length} evaluator status {groups.length === 1 ? "item" : "items"} appear in Submission quality; substantive findings are withheld. The {w.editorialReview?.findings.length || 0} separate writing findings are under Writing improvements.</p>
        </section>
      )}
      {tab === 'quality' && ['complete','needs_human_review'].includes(w.qualityReport?.semanticReviewStatus?.status ?? '') && <p>{groups.length} review issues across {findings.length} occurrences. Each occurrence retains its own edit target.</p>}
      <button type="button" aria-label="Manager Review help" onClick={() => setHelp(true)}>Help (?)</button>
      {process.env.NODE_ENV !== "production" && !readOnly && (
        <aside className="dev-review-tools">
          <div><strong>Development tools</strong><span>Prepares source-safe decisions and only maps requirements already located in proposal sections. Uses zero model tokens.</span></div>
          <button type="button" onClick={autoFillDevelopmentReview}>Dev safe-fill Manager Review</button>
          <AiReviewAutofill proposalId={w.proposalId || undefined} kind="manager" onApply={(data) => {
            const quality = (data.quality || []) as Array<{ id: string; action: ReviewDraft["quality"][string]["action"]; note: string }>;
            const mappings = (data.mappings || []) as Array<{ requirementId: string; sectionKey: string | null; resolution: ReviewDraft["mappings"][string]["resolution"] }>;
            onChange({ ...draft, quality: { ...draft.quality, ...Object.fromEntries(quality.map(item => [item.id, { action: item.action, note: item.note, findingFingerprint: findings.find(finding => finding.id === item.id)?.fingerprint }])) }, mappings: { ...draft.mappings, ...Object.fromEntries(mappings.map(item => [item.requirementId, { sectionKey: item.sectionKey, resolution: item.resolution }])) } });
            setBatchStatus("idle");
          }} />
          <ReviewExportButton text={managerReviewPackage(w.qualityReport || undefined, w.editorialReview || undefined, w.proposalDraft || {})} />
        </aside>
      )}
      <div className="ui-tabs">
        {[
          ["quality", "Submission quality"],
          ["coverage", "Requirement coverage"],
          ["editorial", "Writing improvements"],
          ["sections", "Section instructions"],
          ["history", "Decision history"],
          ["readiness", "Release readiness"],
        ].map(([id, label]) => (
          <button key={id} aria-pressed={tab === id} onClick={() => onChange({ ...draft, managerTab: id as ReviewDraft["managerTab"] })}>
            {label}
          </button>
        ))}
      </div>
      {tab === "quality" && <div className="finding-filters" aria-label="Finding filters">
        <label>Search findings<input type="search" value={findingSearch} onChange={event => setFindingSearch(event.target.value)} placeholder="Text, requirement or evidence ID" /></label>
        <label>Reason<select value={reasonFilter} onChange={event => setReasonFilter(event.target.value)}><option value="all">All reasons</option>{reasons.map(reason => <option key={reason} value={reason}>{reason?.replaceAll("_", " ")}</option>)}</select></label>
        <span>{visibleGroups.length} of {groups.length} issue groups</span>
      </div>}
      {items.length > 0 && (
        <ReviewNavigator
          items={items}
          selected={selected?.id || ""}
          onSelect={(position) => onChange({ ...draft, position })}
          revisit={draft.revisit}
          onRevisit={(revisit) => onChange({ ...draft, revisit })}
        />
      )}
      {tab === "coverage" && !readOnly && (
        <div className="mapping-action-bar">
          <div>
            <strong>Requirement mapping changes</strong>
            <span>
              {mappingChangeCount
                ? `${mappingChangeCount} unsaved mapping ${mappingChangeCount === 1 ? "change" : "changes"}`
                : "No mapping changes to apply"}
            </span>
          </div>
          <button
            className="primary"
            disabled={!mappingChangeCount}
            onClick={() =>
              run("UPDATE_REQUIREMENT_MAPPINGS", {
                requirementSectionOverrides: draft.mappings,
              })
            }
          >
            Apply changed mappings & recheck
          </button>
        </div>
      )}
      {tab === "quality" &&
        (finding && decision ? (
          <>
          {!readOnly && (
            <div className="mapping-action-bar quality-action-bar" role="status">
              <div><strong>Draft quality decisions</strong><span>{batchStatus === "applying" ? "Applying and rechecking…" : pendingQualityDecisions ? `${pendingQualityDecisions} ready to apply` : batchStatus === "applied" ? "Applied and rechecked successfully" : "No unapplied decisions"}</span></div>
              {pendingQualityDecisions > 0 && <button className="primary" disabled={batchStatus === "applying"} onClick={applyQualityDecisions}>{batchStatus === "applying" ? "Applying…" : `Apply ${pendingQualityDecisions} decision${pendingQualityDecisions === 1 ? "" : "s"} & recheck`}</button>}
            </div>
          )}
          <section className="review-question">
            <p className="ui-muted">
              <span className="mapping-id">{finding.id}</span> · {finding.severity} · {finding.code.replaceAll("_", " ")}{finding.reasonCode ? ` · ${finding.reasonCode.replaceAll("_", " ")}` : ""}
            </p>
            <h3>{finding.message}</h3>
            {occurrences.length > 1 && <div>
              <p>This issue appears in {occurrences.length} passages. Review each occurrence; wording and obligations may differ.</p>
              <label htmlFor="issue-occurrence">Occurrence</label>
              <select id="issue-occurrence" value={finding.id} onChange={e=>onChange({...draft,position:e.target.value})}>
                {occurrences.map((f,i)=><option key={f.id} value={f.id}>{i+1}: {f.blockLocation}</option>)}
              </select>
            </div>}
            <blockquote>{finding.offendingExcerpt}</blockquote>
            <p>{finding.evidenceRejectionReason}</p>
            <details className="evidence-comparison" open>
              <summary>Evidence comparison ({finding.evidenceIds.length})</summary>
              {!finding.evidenceIds.length && <p>No evidence is linked to this claim.</p>}
              {finding.evidenceIds.map(id => {
                const evidence = evidenceById.get(id);
                return <article key={id}><header><strong>{id}</strong><span>{evidence?.fileName || "Evidence record unavailable"}</span></header>{evidence ? <><p className="ui-muted">{[evidence.documentType, evidence.sectionTitle, evidence.pageNumber ? `page ${evidence.pageNumber}` : null].filter(Boolean).join(" · ")}</p><blockquote>{evidence.sourceText || evidence.excerpt || "No source excerpt stored."}</blockquote></> : <p>The proposal references this ID, but its source content is not present in the loaded proposal.</p>}</article>;
              })}
            </details>
            <p>
              Sections:{" "}
              {finding.sectionKeys
                .map((k) => w.proposalDraft?.[k]?.title || k)
                .join(" ↔ ")}
            </p>
            <p className="ui-muted">
              Requirements: {finding.requirementIds.join(", ") || "—"} ·
              Evidence: {finding.evidenceIds.join(", ") || "—"}
            </p>
            {finding.previousResolutionAttempt && (
              <p role="status">{finding.previousResolutionAttempt}</p>
            )}
            <label htmlFor="quality-decision">Decision</label>
            <select
              id="quality-decision"
              disabled={readOnly || w.qualityReport?.policyVersion !== "roadmap-v1.1" || finding.code === "semantic_review_required" || (classifierResolutionMode && finding.code !== "semantic_classification_required")}
              value={decision.action}
              onChange={(e) =>
                onChange({
                  ...draft,
                  quality: {
                    ...draft.quality,
                    [finding.id]: {
                      ...decision, findingFingerprint: finding.fingerprint,
                      action: e.target.value as typeof decision.action,
                    },
                  },
                })
              }
            >
              <option value="unresolved">Unresolved</option>
              {finding.sectionKeys.length > 0 && (
                <option value="revise">Replace with final client-facing text</option>
              )}
              {["unsupported_claim", "semantic_classification_required"].includes(finding.code) && (
                <>
                  <option value="remove_claim">Remove passage</option>
                  {w.qualityReport?.policyVersion !== "roadmap-v1.1" && <option value="convert_to_assumption">
                    Convert to assumption
                  </option>}
                  {w.qualityReport?.policyVersion !== "roadmap-v1.1" && <option value="manager_authorize">
                    Authorize commitment
                  </option>}
                </>
              )}
              {finding.severity !== "blocking" && (
                <option value="acknowledge_warning">Acknowledge warning</option>
              )}
            </select>
            <label htmlFor="quality-note">
              {decision.action === "manager_authorize"
                ? "Required authorization rationale"
                : decision.action === "revise"
                  ? "Final client-facing replacement text"
                : "Reviewer note"}
            </label>
            <textarea
              id="quality-note"
              readOnly={readOnly}
              value={decision.action === 'revise' ? decision.replacementText ?? decision.note ?? '' : decision.note ?? ''}
              onChange={(e) =>
                onChange({
                  ...draft,
                  quality: {
                    ...draft.quality,
                    [finding.id]: { ...decision, findingFingerprint: finding.fingerprint, note: e.target.value, replacementText: decision.action === 'revise' ? e.target.value : undefined },
                  },
                })
              }
            />
            {decision.action === "revise" && (decision.replacementText ?? decision.note)?.trim() && <div className="decision-diff replacement-preview" aria-label="Replacement preview">
              <small>Original claim text</small>
              <del>{finding.offendingExcerpt || finding.targetText || "Original passage unavailable"}</del>
              <small>Final manager replacement</small>
              <ins>{decision.replacementText ?? decision.note}</ins>
            </div>}
            {occurrences.length > 1 && ['revise','remove_claim'].includes(decision.action) && <button disabled={readOnly || busy || (decision.action === 'revise' && !(decision.replacementText ?? decision.note ?? '').trim())} onClick={()=>onChange({...draft,quality:{...draft.quality,...Object.fromEntries(occurrences.map(f=>[f.id,{...decision,findingFingerprint:f.fingerprint,semanticKey:f.semanticKey}]))}})}>
              Stage this decision for all {occurrences.length} occurrences
            </button>}
            {!readOnly && (
              <div className="ui-row">
                <span className="ui-muted">{runtime?.localOnly ? "Uses the configured local model; no provider charge." : "Uses the configured paid model API; token charges may apply."}</span>
                <button disabled={busy || w.isRunningWorkflow} aria-busy={busy || w.isRunningWorkflow} onClick={revalidateWithPaidApiConfirmation}>{busy || w.isRunningWorkflow ? "Revalidating…" : "Revalidate saved text"}</button>
              </div>
            )}
          </section>
          </>
        ) : (
          <p>No remaining quality findings.</p>
        ))}
      {tab === "coverage" &&
        (row ? (
          <section className="review-question mapping-review">
            <header>
              <span className="mapping-id">{row.requirementId}</span>
              <span className={`mapping-status ${row.resolution}`}>
                {row.resolution}
              </span>
            </header>
            <div className="mapping-statement">
              <small>Requirement</small>
              <p>{row.statement}</p>
            </div>
            <dl className="mapping-metadata">
              <div>
                <dt>Current proposal sections</dt>
                <dd>
                  {row.proposalSectionKeys
                    .map((key) => w.proposalDraft?.[key]?.title || key)
                    .join(", ") || "Not mapped"}
                </dd>
              </div>
              <div>
                <dt>Evidence</dt>
                <dd>{row.evidenceIds.join(", ") || "No evidence linked"}</dd>
              </div>
            </dl>
            <label htmlFor="mapping-section">Proposal section</label>
            {mappingCandidates.length > 0 && <details>
              <summary>Related proposal passages ({mappingCandidates.length})</summary>
              <p>These are search suggestions. Check the entire requirement before marking it addressed.</p>
              {mappingCandidates.map(candidate=><div key={candidate.location}>
                <strong>{w.proposalDraft?.[candidate.sectionKey]?.title || candidate.sectionKey}</strong>
                <blockquote>{candidate.text}</blockquote>
                <button disabled={readOnly || busy} onClick={()=>onChange({...draft,mappings:{...draft.mappings,[row.requirementId]:{sectionKey:candidate.sectionKey,resolution:'unresolved'}}})}>Select section for review</button>
              </div>)}
            </details>}
            <select
              id="mapping-section"
              disabled={readOnly}
              value={
                draft.mappings[row.requirementId]?.sectionKey ||
                row.proposalSectionKeys[0] ||
                ""
      }
              onChange={(e) =>
                onChange({
                  ...draft,
                  mappings: {
                    ...draft.mappings,
                    [row.requirementId]: {
                      sectionKey: e.target.value || null,
                      resolution: e.target.value ? "addressed" : "unresolved",
                    },
                  },
                })
              }
            >
              <option value="">Select section</option>
              {Object.entries(w.proposalDraft || {}).map(([key, s]) => (
                <option key={key} value={key}>
                  {s.title || key}
                </option>
              ))}
            </select>
            <label htmlFor="mapping-resolution">Coverage decision</label>
            <select
              id="mapping-resolution"
              disabled={readOnly}
              value={
                draft.mappings[row.requirementId]?.resolution || row.resolution
              }
              onChange={(e) =>
                onChange({
                  ...draft,
                  mappings: {
                    ...draft.mappings,
                    [row.requirementId]: {
                      sectionKey:
                        draft.mappings[row.requirementId]?.sectionKey ||
                        row.proposalSectionKeys[0] ||
                        null,
                      resolution: e.target.value as
                        "addressed" | "excluded" | "unresolved",
                    },
                  },
                })
              }
            >
              <option value="unresolved">Needs response</option>
              <option value="addressed">Addressed</option>
              <option value="excluded">Explicitly excluded</option>
            </select>
          </section>
        ) : (
          <p>No requirement mappings recorded.</p>
        ))}
      {tab === "readiness" && <Release3ReadinessPanel />}
      {tab === "editorial" && w.editorialReview && (
        <EditorialFindings
          draft={w.proposalDraft || {}}
          report={w.editorialReview}
          resolutions={w.editorialResolutions}
          cycle={w.editorialCycle}
          disabled={readOnly || w.isRunningWorkflow}
          onResolve={async (findingId, decision) => {
            await run("RESOLVE_EDITORIAL_FINDING", { findingId, decision });
          }}
        />
      )}
      {tab === "sections" && (
        <section>
          <p className="ui-muted">
            Targeted revision instructions use the existing regeneration
            workflow.
          </p>
          {Object.entries(w.proposalDraft || {}).map(([key, s]) => (
            <label key={key} className="review-question">
              {s.title || key}
              <small>Instruction to AI/editor — this text must not appear verbatim in the proposal.</small>
              <textarea
                readOnly={readOnly}
                value={draft.feedback[key] || ""}
                onChange={(e) =>
                  onChange({
                    ...draft,
                    feedback: { ...draft.feedback, [key]: e.target.value },
                  })
                }
              />
            </label>
          ))}
          {!readOnly && (
            <button
              onClick={() =>
                run("APPLY_QUALITY_RESOLUTIONS", {
                  qualityFindingResolutions: {},
                  managerFeedback: draft.feedback,
                })
              }
            >
              Apply section instructions & recheck
            </button>
          )}
        </section>
      )}
      {tab === "history" && (
        <section className="decision-history">
          <header>
            <h3>Recorded decisions</h3>
            <p className="ui-muted">
              A readable audit trail of manager actions retained with this
              proposal.
            </p>
          </header>
          {Object.entries(w.qualityFindingResolutions).map(([id, d]) => (
            <article key={id} className="decision-card">
              <div>
                <span className="decision-type">Submission quality</span>
                <strong>{id}</strong>
                <span className="decision-action">
                  {d.action.replaceAll("_", " ")}
                </span>
              </div>
              {d.note && (
                <p>
                  <small>Manager note</small>
                  {d.note}
                </p>
              )}
            </article>
          ))}
          {Object.entries(w.editorialResolutions).map(([id, d]) => (
            <details key={id} className="decision-card">
              <summary>
                <span className="decision-type">Writing improvement</span>
                <strong>{id}</strong>
                <span className="decision-action">{d.action}</span>
              </summary>
              {d.patches?.map((p, i) => (
                <div key={i} className="decision-diff">
                  <small>Before</small>
                  <del>{p.before}</del>
                  <small>After</small>
                  <ins>{p.after}</ins>
                </div>
              ))}
            </details>
          ))}
          {!Object.keys(w.qualityFindingResolutions).length &&
            !Object.keys(w.editorialResolutions).length && (
              <p className="empty-panel">
                No decisions have been recorded yet.
              </p>
            )}
          <p className="ui-muted">
            Applied decisions remain recorded even when the finding no longer
            appears in the current report.
          </p>
        </section>
      )}
      {help && <Dialog title="Manager Review help" onClose={() => setHelp(false)}>
        <p><strong>Review flow:</strong> Submission Questions → Quality Gate → Requirement Mapping → Writing Improvement → Approval.</p>
        <p><strong>Blockers</strong> must be resolved. Warnings may be accepted with a recorded decision. Quality Gate protects evidence and commitments; Requirement Mapping confirms coverage; Writing Improvement checks clarity, repetition, consistency, and presentation.</p>
        <p><strong>Auto Fix</strong> applies a deterministic safe change. <strong>Edit manually</strong> requires final client-facing replacement text. <strong>Accept as-is</strong> records that the manager reviewed an eligible warning; it can be reopened before approval. Recheck after changing proposal content.</p>
        <p>Approval is safe only when no blockers or writing findings requiring action remain and all draft decisions have been applied.</p>
      </Dialog>}
    </>
  );
}
