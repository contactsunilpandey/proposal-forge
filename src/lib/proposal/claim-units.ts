export type ClaimUnit = { id: string; start: number; end: number; text: string };
export const CLAIM_UNIT_CONTRACT_VERSION = 'clause-units-v1' as const;

/*
 * These expressions identify conservative grammatical boundaries only. They do
 * not classify a clause, decide materiality, or exempt it from review.
 *
 * A coordinating word is a useful boundary only when the text after it looks
 * like a separately worded clause (subject + finite/modal verb). This avoids
 * splitting ordinary verb or noun lists such as "ingest and store records".
 */
const CLAUSE_START = /^(?:(?:but|however|while|whereas|and)\s+)?(?:the\s+|an?\s+|this\s+|that\s+|these\s+|those\s+|we\s+|it\s+|they\s+|you\s+|[A-Z][\w./'-]*\s+)?(?:[\w./'-]+\s+){0,5}(?:am|is|are|was|were|be|has|have|had|do|does|did|can|could|may|might|must|shall|should|will|would|needs?|requires?|includes?|excludes?|supports?|provides?|delivers?|ensures?|preserves?|allows?|uses?|integrates?|remains?|applies?)\b/i;

function looksLikeIndependentClause(value: string): boolean {
  return CLAUSE_START.test(value.trimStart().replace(/^(?:[-*•]|\d+[.)])\s+/, ''));
}

function clauseBoundaries(sentence: string): number[] {
  const boundaries = new Set<number>();

  // Semicolons commonly separate complete clauses. Keep the separator and
  // following whitespace with the preceding unit so all units remain lossless.
  for (const match of sentence.matchAll(/;\s*/g)) {
    const boundary = match.index + match[0].length;
    if (looksLikeIndependentClause(sentence.slice(0, match.index))
      && looksLikeIndependentClause(sentence.slice(boundary))) {
      boundaries.add(boundary);
    }
  }

  // Preserve hard line boundaries when both lines contain complete clauses.
  // Bullets are retained verbatim in the following unit.
  for (const match of sentence.matchAll(/\r?\n+/g)) {
    const boundary = match.index + match[0].length;
    if (looksLikeIndependentClause(sentence.slice(0, match.index))
      && looksLikeIndependentClause(sentence.slice(boundary))) {
      boundaries.add(boundary);
    }
  }

  // Contrastive/coordinating clauses may carry a different obligation within
  // one sentence. Start the next unit at the connector and retain punctuation
  // in the previous unit. A separately worded right-hand clause is required.
  for (const match of sentence.matchAll(/(?:,\s*)?\b(?:but|however|while|whereas|and)\b\s+/gi)) {
    const connectorOffset = match.index + (match[0].startsWith(',') ? match[0].search(/[A-Za-z]/) : 0);
    const leftEnd = match.index + (match[0].startsWith(',') ? match[0].indexOf(',') + 1 : 0);
    const left = sentence.slice(0, leftEnd || match.index);
    const right = sentence.slice(connectorOffset);
    if (looksLikeIndependentClause(left) && looksLikeIndependentClause(right)) {
      boundaries.add(connectorOffset);
    }
  }

  return [...boundaries].sort((a, b) => a - b);
}

/**
 * Losslessly divides prose into application-owned span hints. Units are
 * grammatical boundaries only; semantic classification and risk decisions
 * remain the evaluator's responsibility.
 */
export function claimUnits(text: string): ClaimUnit[] {
  if (!text) return [];

  const sentences = [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text)];
  const spans: Array<{ start: number; end: number }> = [];

  for (const sentence of sentences) {
    const sentenceStart = sentence.index;
    const sentenceEnd = sentenceStart + sentence.segment.length;
    const boundaries = clauseBoundaries(sentence.segment);
    let start = sentenceStart;
    for (const relativeEnd of boundaries) {
      const end = sentenceStart + relativeEnd;
      if (end > start) spans.push({ start, end });
      start = end;
    }
    if (sentenceEnd > start) spans.push({ start, end: sentenceEnd });
  }

  // Sentence segmentation may treat a numbered list marker ("2. ") as its own
  // sentence. Attach that marker to the following prose before assigning IDs.
  const normalized: Array<{ start: number; end: number }> = [];
  for (let index = 0; index < spans.length; index += 1) {
    const current = spans[index];
    if (/^\s*(?:[-*•]|\d+[.)])\s*$/.test(text.slice(current.start, current.end)) && spans[index + 1]) {
      normalized.push({ start: current.start, end: spans[index + 1].end });
      index += 1;
    } else {
      normalized.push(current);
    }
  }

  return normalized.map(({ start, end }, index) => ({
    id: `s${index}`,
    start,
    end,
    text: text.slice(start, end),
  }));
}
