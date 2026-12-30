"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { useProposalWorkflow } from "@/components/chat/useProposalWorkflow";
import { useReviewDraft } from "./useReviewDraft";
import { ClarificationReview } from "./ClarificationReview";
import { ManagerReview } from "./ManagerReview";
import { emptyReviewDraft } from "@/lib/workflow/review-draft";
import { Dialog } from "./Dialog";
import { pendingSemanticPassageCount, semanticClassificationIssueCount, substantiveBlockingCount } from "@/lib/proposal/quality-actions";
type Workflow = ReturnType<typeof useProposalWorkflow>;
export function ReviewPage({
  proposalId: explicitProposalId,
  workflow: w,
  kind,
  summary,
  onPage,
  onDirty,
  onError,
  reload,
}: {
  proposalId?: string;
  workflow: Workflow;
  kind: "clarification" | "manager";
  summary: boolean;
  onPage: (page: string) => void;
  onDirty: (dirty: boolean) => void;
  onError: (message: string) => void;
  reload: () => Promise<void>;
}) {
  const activeProposalId = explicitProposalId || w.proposalId || undefined;
  const initial = useMemo(
    () => ({
      ...emptyReviewDraft(),
      answers: w.userAnswers,
      gaps: w.gapDecisions,
      quality: w.qualityFindingResolutions,
      mappings: w.requirementSectionOverrides,
      feedback: w.managerFeedback || {},
    }),
    [
      w.userAnswers,
      w.gapDecisions,
      w.qualityFindingResolutions,
      w.requirementSectionOverrides,
      w.managerFeedback,
    ],
  );
  const [revision, setRevision] = useState(0),
    [applying, setApplying] = useState(false),
    [confirm, setConfirm] = useState(false),
    [invalid, setInvalid] = useState<string[]>([]);
  const operationLock = useRef(false);
  const r = useReviewDraft(
    activeProposalId,
    kind,
    initial,
    String(revision),
    onError,
  );
  useEffect(() => {
    onDirty(r.dirty && !w.isWorkflowCompleted);
    return () => onDirty(false);
  }, [r.dirty, onDirty, w.isWorkflowCompleted]);
  const readOnly = w.isWorkflowCompleted;
  async function save(action: "save" | "submit") {
    if (action === "submit" && kind === "clarification") {
      const missing = w.clarificationQuestions.filter(
        (q) => !r.draft.answers[q]?.trim(),
      );
      setInvalid(missing);
      if (missing.length) return;
    }
    if (await r.command(action)) onPage("workspace");
  }
  async function proceed() {
    setConfirm(false);
    if (await r.command("continue")) {
      await reload();
      onPage("workspace");
    }
  }
  async function run(action: string, payload: object) {
    if (operationLock.current) return false;
    operationLock.current = true;
    setApplying(true);
    try {
      if (!(await r.command("save"))) return false;
      const checkpoint = await fetch("/api/proposal/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposalId: w.proposalId,
          kind,
          action: "load",
        }),
      });
      const version = await checkpoint.json();
      const res = await fetch("/api/proposal/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposalId: w.proposalId,
          kind,
          action: "apply",
          basis: version.basis,
          operation: action,
          payload,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Correction failed");
      await reload();
      if (res.status === 202) return true;
      if (data.revalidation?.status === "failed") {
        throw new Error(data.state?.qualityReport?.semanticReviewStatus?.message || "Semantic review could not complete. Manager findings remain unpublished.");
      }
      // Refresh only applied decision fields in the saved draft; other partial work stays intact.
      const response = await fetch("/api/proposal/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposalId: w.proposalId,
          kind,
          action: "load",
        }),
      });
      const latest = await response.json();
      const next = {
        ...r.draft,
        quality: data.state?.qualityFindingResolutions || r.draft.quality,
        mappings: data.state?.requirementSectionOverrides || r.draft.mappings,
        feedback:
          action === "APPLY_QUALITY_RESOLUTIONS" ? {} : r.draft.feedback,
      };
      const saved = await fetch("/api/proposal/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposalId: w.proposalId,
          kind,
          action: "save",
          basis: latest.basis,
          draft: next,
        }),
      });
      if (!saved.ok)
        throw new Error(
          "Correction applied, but refreshing your draft failed. Reload the saved review.",
        );
      setRevision((x) => x + 1);
      return true;
    } catch (e) {
      onError(e instanceof Error ? e.message : "Correction failed");
      return false;
    } finally {
      setApplying(false);
      operationLock.current = false;
    }
  }
  const answered = w.clarificationQuestions.filter((q) =>
    r.draft.answers[q]?.trim(),
  ).length;
  const submitted = Boolean(r.saved?.submittedBasis) && !r.dirty;
  const acceptedEditorial = (w.editorialReview?.findings || []).filter((finding) => {
    const resolution = w.editorialResolutions?.[finding.id];
    return resolution?.action === "accept" && resolution.fingerprint === finding.fingerprint;
  }).length;
  const actionableEditorial = Math.max(0, (w.editorialReview?.findings.length || 0) - acceptedEditorial);
  const substantiveBlockers = substantiveBlockingCount(w.qualityReport);
  const pendingSemanticPassages = pendingSemanticPassageCount(w.qualityReport);
  const semanticClassificationIssues = semanticClassificationIssueCount(w.qualityReport);
  const substantiveFindingsWithheld = w.qualityReport?.policyVersion === "roadmap-v1.1"
    && (Boolean(w.qualityReport.claimReview?.incomplete)
      || Boolean(w.qualityReport.semanticReviewStatus && !["complete", "needs_human_review"].includes(w.qualityReport.semanticReviewStatus.status)));
  return (
    <>
      {summary ? (
        <section className="review-summary">
          <p className="ui-muted">Workflow paused for human input</p>
          <h2>
            {kind === "clarification"
              ? "Clarification required"
              : "Manager review required"}
          </h2>
          <div className="summary-counts">
            {kind === "clarification" ? (
              <>
                <div>
                  <strong>
                    {w.clarificationQuestions.length - answered} remaining
                  </strong>
                  <span>
                    of {w.clarificationQuestions.length} priority questions
                  </span>
                </div>
                <div>
                  <strong>
                    {
                      w.classifiedGaps.filter(
                        (g) =>
                          !w.clarificationGapIds.includes(g.id) &&
                          !r.draft.gaps[g.id]?.resolution?.trim(),
                      ).length
                    }{" "}
                    remaining
                  </strong>
                  <span>additional gaps</span>
                </div>
              </>
            ) : (
              <>
                <div>
                  <strong>
                    {substantiveFindingsWithheld ? "Substantive findings withheld" : `${substantiveBlockers} substantive blockers`}
                  </strong>
                  <span>{substantiveFindingsWithheld ? `${pendingSemanticPassages} passages pending · manager findings unpublished` : `${pendingSemanticPassages} passages pending · ${semanticClassificationIssues} classifier issues`}</span>
                </div>
                <div>
                  <strong>
                    {w.qualityReport?.summary.addressed || 0} addressed
                  </strong>
                  <span>
                    of {w.qualityReport?.summary.requirements || 0} requirements
                  </span>
                </div>
                <div>
                  <strong>
                    {actionableEditorial} writing findings requiring action
                  </strong>
                  <span>
                    {acceptedEditorial} reviewed and accepted as-is
                  </span>
                </div>
              </>
            )}
          </div>
          {submitted && (
            <p className="success">
              Submitted and validated. Workflow remains paused until you{" "}
              {kind === "clarification" ? "proceed" : "approve"}.
            </p>
          )}
          <div className="ui-row">
            <button
              className={submitted ? "" : "primary"}
              onClick={() => onPage(kind)}
            >
              {submitted
                ? "View or edit submitted decisions"
                : "Open review / resume saved work"}
            </button>
            {submitted && (
              <button
                className="primary"
                onClick={() =>
                  kind === "manager" ? setConfirm(true) : proceed()
                }
              >
                {kind === "manager"
                  ? "Approve & complete"
                  : "Proceed to proposal generation"}
              </button>
            )}
          </div>
        </section>
      ) : (
        <>
          {r.loadError ? (
            <section className="review-summary" role="alert">
              <h2>Could not load saved review</h2>
              <p>{r.loadError}</p>
              <button
                type="button"
                className="primary"
                onClick={() => setRevision((x) => x + 1)}
              >
                Retry
              </button>
            </section>
          ) : !r.ready ? (
            <div className="ui-activity-row">
              <span className="ui-spinner" aria-hidden="true" />
              <p style={{ margin: 0 }}>Loading saved review…</p>
            </div>
          ) : kind === "clarification" ? (
          <ClarificationReview
            proposalId={w.proposalId || undefined}
              questions={w.clarificationQuestions}
              gaps={w.classifiedGaps}
              selectedGapIds={w.clarificationGapIds}
              draft={r.draft}
              onChange={r.setDraft}
              readOnly={readOnly}
            />
          ) : (
            <ManagerReview
              workflow={w}
              draft={r.draft}
              onChange={r.setDraft}
              run={run}
              busy={applying || r.busy}
              readOnly={readOnly}
            />
          )}
        </>
      )}
      {invalid.length > 0 && (
        <section role="alert" className="global-error">
          <strong>{invalid.length} required answers need attention</strong>
          {invalid.map((q) => (
            <button
              className="overview-item"
              key={q}
              onClick={() => {
                const i = w.clarificationQuestions.indexOf(q);
                r.setDraft({
                  ...r.draft,
                  position: w.clarificationGapIds[i] || "question:" + q,
                });
                requestAnimationFrame(() => {
                  const input = document.getElementById("review-answer");
                  input?.setAttribute("aria-invalid", "true");
                  input?.focus();
                });
              }}
            >
              {q}
            </button>
          ))}
        </section>
      )}
      <footer className="review-footer">
        <span role="status">
          {r.dirty
            ? "Unsaved changes"
            : r.saved
              ? "Saved " + new Date(r.saved.savedAt).toLocaleString()
              : "No saved draft yet"}
        </span>
        {!summary && !readOnly && (
          <div className="ui-row">
            <button disabled={!r.ready || r.busy} onClick={() => save("save")}>
              Save progress & return
            </button>
            <button
              className="primary"
              disabled={!r.ready || r.busy}
              onClick={() => save("submit")}
            >
              Submit {kind === "clarification" ? "answers" : "decisions"}
            </button>
          </div>
        )}
      </footer>
      {(r.busy || applying) && (
        <Dialog
          title={
            applying
              ? "Completing validation before publishing decisions"
              : "Saving / validating review"
          }
          blocking
        >
          <p>Your work is being processed. Please wait.</p>
        </Dialog>
      )}
      {confirm && (
        <Dialog
          title="Approve this proposal?"
          onClose={() => setConfirm(false)}
        >
          <p>This completes the workflow and enables proposal chat.</p>
          <button className="primary" onClick={proceed}>
            Approve & complete
          </button>
        </Dialog>
      )}
    </>
  );
}
