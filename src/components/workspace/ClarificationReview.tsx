"use client";
import { useState } from "react";
import { ReviewNavigator } from "./ReviewNavigator";
import type { ReviewDraft } from "@/lib/workflow/review-draft";
import type { ProposalGap, GapHandling } from "@/lib/workflow/gap-analysis";
import { AiReviewAutofill } from "./AiReviewAutofill";
import { ReviewExportButton } from "./ReviewExportButton";
import { clarificationReviewPackage } from "@/lib/workflow/review-export";
export function ClarificationReview({
  questions,
  gaps,
  selectedGapIds,
  draft,
  onChange,
  readOnly = false,
  proposalId,
}: {
  questions: string[];
  gaps: ProposalGap[];
  selectedGapIds: string[];
  draft: ReviewDraft;
  onChange: (d: ReviewDraft) => void;
  readOnly?: boolean;
  proposalId?: string;
}) {
  const items = [
    ...questions.map((q, i) => ({
      id: selectedGapIds[i] || "question:" + q,
      label: q,
      question: q,
      gap: undefined as ProposalGap | undefined,
    })),
    ...gaps
      .filter((g) => !selectedGapIds.includes(g.id))
      .map((g) => ({
        id: g.id,
        label: g.question || g.statement,
        question: "",
        gap: g,
      })),
  ];
  const selected = items.find((x) => x.id === draft.position) || items[0];
  const [lookup, setLookup] = useState(false),
    [source, setSource] = useState("");
  if (!selected) return <p>No clarification questions are recorded.</p>;
  const value = selected.question
    ? draft.answers[selected.question] || ""
    : draft.gaps[selected.id]?.resolution || "";
  const autoFillDevelopmentReview = () => onChange({
    ...draft,
    answers: Object.fromEntries(questions.map((question) => [
      question,
      draft.answers[question]?.trim() || "Not established in the supplied source documents. Treat this as an unresolved Discovery item and do not invent a value or supplier commitment.",
    ])),
    gaps: {
      ...draft.gaps,
      ...Object.fromEntries(gaps.map((gap) => [gap.id, draft.gaps[gap.id]?.resolution?.trim()
        ? draft.gaps[gap.id]
        : { handling: "resolve_during_discovery" as const, resolution: "Not established in the supplied source documents; validate and agree this item during Discovery." }])),
    },
  });
  const setValue = (text: string) =>
    onChange(
      selected.question
        ? { ...draft, answers: { ...draft.answers, [selected.question]: text } }
        : {
            ...draft,
            gaps: {
              ...draft.gaps,
              [selected.id]: {
                handling: draft.gaps[selected.id]?.handling || "provide_answer",
                resolution: text,
              },
            },
          },
    );
  return (
    <>
      <h2>
        {readOnly ? "Submitted clarification answers" : "Clarification review"}
      </h2>
      {process.env.NODE_ENV !== "production" && !readOnly && (
        <aside className="dev-review-tools">
          <div><strong>Development tools</strong><span>Uses cautious source-safe answers and zero model tokens. Existing answers are preserved.</span></div>
          <button type="button" onClick={autoFillDevelopmentReview}>Dev safe-fill clarifications</button>
          <AiReviewAutofill proposalId={proposalId} kind="clarification" onApply={(data) => {
            const answers = (data.answers || []) as Array<{ question: string; answer: string }>;
            const generatedGaps = (data.gaps || []) as Array<{ id: string; handling: GapHandling; resolution: string }>;
            onChange({ ...draft, answers: { ...draft.answers, ...Object.fromEntries(answers.map(item => [item.question, item.answer])) }, gaps: { ...draft.gaps, ...Object.fromEntries(generatedGaps.map(item => [item.id, { handling: item.handling, resolution: item.resolution }])) } });
          }} />
          <ReviewExportButton text={clarificationReviewPackage(questions, gaps)} />
        </aside>
      )}
      <ReviewNavigator
        items={items.map((x) => ({
          ...x,
          answer: x.question
            ? draft.answers[x.question]
            : draft.gaps[x.id]?.resolution || "",
          done: Boolean(
            x.question
              ? draft.answers[x.question]?.trim()
              : draft.gaps[x.id]?.resolution?.trim(),
          ),
        }))}
        selected={selected.id}
        onSelect={(id) => onChange({ ...draft, position: id })}
        revisit={draft.revisit}
        onRevisit={(revisit) => onChange({ ...draft, revisit })}
      />
      <section className="review-question">
        <p className="ui-muted">
          {selected.gap
            ? `Gap · ${selected.gap.priority} · ${selected.id}`
            : "Priority question"}
        </p>
        <h3>{selected.label}</h3>
        {selected.gap && (
          <>
            <p>{selected.gap.statement}</p>
            <label htmlFor="gap-handling">Handling decision</label>
            <select
              id="gap-handling"
              disabled={readOnly}
              value={draft.gaps[selected.id]?.handling || "provide_answer"}
              onChange={(e) =>
                onChange({
                  ...draft,
                  gaps: {
                    ...draft.gaps,
                    [selected.id]: {
                      handling: e.target.value as GapHandling,
                      resolution: value,
                    },
                  },
                })
              }
            >
              {[
                "provide_answer",
                "proceed_with_assumption",
                "include_as_risk",
                "resolve_during_discovery",
                "ask_client",
                "no_action",
              ].map((x) => (
                <option key={x} value={x}>
                  {x.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </>
        )}
        <label htmlFor="review-answer">Answer or documented resolution</label>
        <textarea
          id="review-answer"
          readOnly={readOnly}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          rows={8}
        />
        {!readOnly && (
          <button onClick={() => setLookup(!lookup)} aria-expanded={lookup}>
            Reuse an earlier answer
          </button>
        )}
        {lookup && (
          <aside className="answer-lookup">
            <label htmlFor="answer-source">Earlier answer</label>
            <select
              id="answer-source"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            >
              <option value="">Choose a question</option>
              {questions
                .filter((q) => q !== selected.question && draft.answers[q])
                .map((q) => (
                  <option key={q} value={q}>
                    {q}
                  </option>
                ))}
            </select>
            <blockquote>{draft.answers[source]}</blockquote>
            <button
              disabled={!source}
              onClick={() => {
                setValue(
                  value
                    ? value + "\n\n" + draft.answers[source]
                    : draft.answers[source],
                );
                setLookup(false);
              }}
            >
              Insert answer into current draft
            </button>
            <p className="ui-muted">
              Inserted text is independent. Review it for this question;
              existing text is retained.
            </p>
          </aside>
        )}
      </section>
    </>
  );
}
