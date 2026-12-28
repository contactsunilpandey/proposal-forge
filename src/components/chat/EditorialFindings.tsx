"use client";
import { useRef, useState } from "react";
import type { ProposalDraft } from "@/lib/workflow/state";
import {
  evaluateEditorialQuality,
  type EditorialReviewReport,
  type EditorialCycleState,
  type EditorialFinding,
} from "@/lib/proposal/editorial-review";
import {
  paragraphAt,
  suggestedEditorialPatches,
  type EditorialDecision,
  type EditorialResolutions,
} from "@/lib/proposal/editorial-resolution";

function passageLabel(draft: ProposalDraft, location: string) {
  const match = /^(.*)\.blocks\[(\d+)\]$/.exec(location);
  return match
    ? `${draft[match[1]]?.title || match[1]} · passage ${Number(match[2]) + 1}`
    : "Affected text";
}
interface Props {
  draft: ProposalDraft;
  report: EditorialReviewReport;
  resolutions?: EditorialResolutions;
  cycle?: EditorialCycleState;
  disabled: boolean;
  onResolve?: (id: string, decision: EditorialDecision) => void | Promise<void>;
}

function Finding({
  finding,
  draft,
  resolutions = {},
  cycle,
  disabled,
  onResolve,
}: Omit<Props, "report"> & { finding: EditorialFinding }) {
  const [editing, setEditing] = useState(false);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const patches = suggestedEditorialPatches(draft, finding);
  const accepted =
    resolutions[finding.id]?.action === "accept" &&
    resolutions[finding.id]?.fingerprint === finding.fingerprint;
  const editable = finding.blockLocations.filter((location) =>
    paragraphAt(draft, location),
  );
  const manual = editable.flatMap((location) => {
    const before = paragraphAt(draft, location)!.block.text;
    return edits[location] !== undefined && edits[location] !== before
      ? [{ location, before, after: edits[location] }]
      : [];
  });
  const automaticUnavailable = Boolean(cycle?.limitReached);
  const resolve = (action: EditorialDecision["action"]) =>
    onResolve?.(finding.id, {
      action,
      fingerprint: finding.fingerprint!,
      ...(action === "manual" ? { patches: manual } : {}),
    });

  return (
    <article id={`editorial-${finding.id}`} className="editorial-finding">
      <header>
        <div>
          <span className={`finding-severity ${finding.severity}`}>
            {finding.severity}
          </span>
          <strong>
            {finding.sectionKeys
              .map((key) => draft[key]?.title || key)
              .join(" ↔ ")}
          </strong>
        </div>
        {accepted && <span className="finding-resolved">Accepted as-is</span>}
      </header>
      <section className="finding-reason">
        <small>Why this was flagged</small>
        <p>{finding.explanation}</p>
      </section>
      <section>
        <small>Affected text</small>
        {finding.code === "semantic_format" && (
          <table className="semantic-values">
            <thead><tr><th>Field</th><th>Raw</th><th>Display</th></tr></thead>
            <tbody>
              {(finding.snippets || []).flatMap((snippet) =>
                [...snippet.text.matchAll(/((?:contingency|margin|discount|billing|percentage|percent)[^\d]{0,24})(0\.\d+)/gi)].map((match, index) => {
                  const raw = Number(match[2]);
                  return <tr key={`${snippet.location}-${index}`}><td>{match[1].trim()}</td><td>{match[2]}</td><td>{raw.toLocaleString(undefined, { style: "percent", maximumFractionDigits: 2 })}</td></tr>;
                }),
              )}
            </tbody>
          </table>
        )}
        <div className="finding-snippets">
          {(finding.snippets?.length
            ? finding.snippets
            : [{ location: "", text: finding.excerpt }]
          ).map((snippet, index) => (
            <blockquote key={snippet.location || index}>
              <span>{passageLabel(draft, snippet.location)}</span>
              <p>{snippet.text}</p>
            </blockquote>
          ))}
        </div>
      </section>
      <section className="finding-suggestion">
        <small>Recommended correction</small>
        <p>{finding.suggestedAction}</p>
      </section>
      {patches.length > 0 && (
        <details className="suggested-preview">
          <summary>
            Preview suggested fix ({patches.length} passage
            {patches.length === 1 ? "" : "s"})
          </summary>
          {patches.map((patch) => (
            <div key={patch.location} className="suggested-diff">
              <strong>{passageLabel(draft, patch.location)}</strong>
              <small>Current text</small>
              <del>{patch.before}</del>
              <small>Suggested text</small>
              <ins>{patch.after}</ins>
            </div>
          ))}
        </details>
      )}
      {!patches.length && (
        <p className="finding-help">
          No automatic edit is safe for this finding.{" "}
          {editable.length
            ? "Edit the affected passages using supported facts."
            : "Use the section review controls for this structured content."}
        </p>
      )}
      <div className="finding-actions">
        {accepted && <button type="button" disabled={disabled || !onResolve} onClick={() => resolve("reopen")}>Change decision / Reopen finding</button>}
        <button
          type="button"
          disabled={
            disabled ||
            !finding.fingerprint ||
            accepted ||
            !patches.length ||
            automaticUnavailable ||
            !onResolve
          }
          title={
            automaticUnavailable
              ? "The configured automatic correction and recheck limit has been reached."
              : undefined
          }
          onClick={() => resolve("apply")}
        >
          Apply suggested fix
        </button>
        <button
          type="button"
          disabled={
            disabled ||
            !finding.fingerprint ||
            accepted ||
            finding.severity === "blocking" ||
            !onResolve
          }
          onClick={() => resolve("accept")}
        >
          Accept as-is
        </button>
        {editable.length > 0 && (
          <button
            type="button"
            disabled={disabled || !finding.fingerprint || !onResolve}
            onClick={() => setEditing(!editing)}
          >
            {editing ? "Cancel edit" : "Edit manually"}
          </button>
        )}
      </div>
      {automaticUnavailable && patches.length > 0 && (
        <p className="finding-help">
          Automatic apply is unavailable because the configured recheck limit
          was reached. The preview remains available so you can assess the
          change and edit the passage manually.
        </p>
      )}
      {finding.severity === "blocking" && (
        <p className="finding-blocker">
          This material conflict must be corrected before final approval.
        </p>
      )}
      {editing && (
        <section className="manual-passage-editor">
          {editable.map((location) => (
            <label key={location}>
              Replacement client-facing text — {passageLabel(draft, location)}
              <textarea
                aria-label={`Edit ${passageLabel(draft, location)}`}
                value={
                  edits[location] ?? paragraphAt(draft, location)!.block.text
                }
                onChange={(event) =>
                  setEdits({ ...edits, [location]: event.target.value })
                }
              />
            </label>
          ))}
          <button
            type="button"
            className="primary"
            disabled={disabled || !finding.fingerprint || !manual.length}
            onClick={() => resolve("manual")}
          >
            Save passage edits & recheck
          </button>
        </section>
      )}
    </article>
  );
}

export function EditorialFindings(props: Props) {
  const [openGroups, setOpenGroups] = useState<string[]>([]);
  const [result, setResult] = useState<string>("");
  const reviewRef = useRef<HTMLElement>(null);
  const refreshed = props.report.findings.some(
    (finding) => !finding.fingerprint,
  )
    ? evaluateEditorialQuality(props.draft)
    : props.report;
  const report =
    refreshed.findings.length || !props.report.findings.length
      ? refreshed
      : props.report;
  const groupKey = (finding: EditorialFinding) => `${finding.code}|${[...finding.sectionKeys].sort().join("|")}`;
  const groups = [...new Set(report.findings.map(groupKey))];
  const resolvedCount = Object.entries(props.resolutions || {}).filter(([findingId, resolution]) =>
    resolution.action !== "reopen" && !report.findings.some((finding) => finding.id === findingId),
  ).length;
  const resolve = async (id: string, decision: EditorialDecision) => {
    setResult("Applying and rechecking…");
    await props.onResolve?.(id, decision);
    setResult(decision.action === "accept" ? "Accepted as-is." : decision.action === "reopen" ? "Finding reopened." : "Recheck completed. Resolved findings are hidden; findings still detected remain below.");
  };
  const nextFinding = () => {
    const finding = report.findings.find((item) => props.resolutions?.[item.id]?.action !== "accept");
    if (finding) document.getElementById(`editorial-${finding.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  return (
    <section className="editorial-review">
      <header className="editorial-summary">
        <div>
          <strong>Writing quality review</strong>
          <span>{report.scorecard.total}/100 score</span>
        </div>
        <div>
          <strong>{report.findings.length}</strong>
          <span>requiring action</span>
        </div>
        <div><strong>{resolvedCount}</strong><span>resolved or reviewed</span></div>
        <div>
          <strong>
            {props.cycle?.completed ?? 0} of {props.cycle?.maximum ?? 2}
          </strong>
          <span>automatic rechecks used</span>
        </div>
      </header>
      {result && <div role="status" className="correction-result">{result} <button type="button" onClick={nextFinding}>Next unresolved finding</button></div>}
      {props.cycle?.limitReached && (
        <div className="correction-limit" role="status">
          <strong>Automatic correction paused</strong>
          <p>
            The configured {props.cycle.maximum}-cycle limit prevents repeated
            automatic edits from looping indefinitely. Review the remaining
            findings, accept eligible wording, or edit affected passages
            manually.
          </p>
        </div>
      )}
      {!groups.length && (
        <p className="empty-panel">No editorial findings remain.</p>
      )}
      <section ref={reviewRef}>
      {groups.map((key) => {
        const findings = report.findings.filter(
          (finding) => groupKey(finding) === key,
        );
        const code = findings[0].code;
        const sections = new Set(
          findings.flatMap((finding) => finding.sectionKeys),
        );
        return (
          <details
            key={key}
            className="editorial-group"
            open={groups.length === 1 || openGroups.includes(key)}
            onToggle={(event) => setOpenGroups((current) => event.currentTarget.open ? [...new Set([...current, key])] : current.filter((item) => item !== key))}
          >
            <summary>
              <span>{code.replaceAll("_", " ")}</span>
              <small>
                {[...sections].map((section) => props.draft[section]?.title || section).join(" ↔ ")} — {findings.reduce((sum, finding) => sum + Math.max(1, finding.blockLocations.length), 0)} passage{findings.reduce((sum, finding) => sum + Math.max(1, finding.blockLocations.length), 0) === 1 ? "" : "s"}
              </small>
            </summary>
            <div>
              {findings.map((finding) => (
                <Finding
                  key={finding.id + finding.fingerprint}
                  {...props}
                  onResolve={resolve}
                  finding={finding}
                />
              ))}
            </div>
          </details>
        );
      })}
      </section>
    </section>
  );
}
