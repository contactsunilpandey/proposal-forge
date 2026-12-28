import type { Document } from "@langchain/core/documents";
import type { EvidenceReference } from "./structured-content";
import { stableId } from "./quality-gate";
import type { GapDecision, ProposalGap } from "@/lib/workflow/gap-analysis";

export interface EvidenceContext {
  text: string;
  references: EvidenceReference[];
}

export function buildEvidenceContext(documents: Document[], maxCharacters = 18_000, prefix = "E"): EvidenceContext {
  const references: EvidenceReference[] = [];
  const blocks: string[] = [];
  let length = 0;
  for (const document of documents) {
    const metadata = document.metadata ?? {};
    const locationParts = [
      String(metadata.documentId ?? metadata.fileName ?? "unknown"),
      String(metadata.sheetName ?? metadata.worksheetName ?? ""),
      String(metadata.tableId ?? ""), String(metadata.tableRange ?? metadata.range ?? metadata.cellRange ?? ""),
      String(metadata.rowIndex ?? ""), String(metadata.pageNumber ?? ""),
      String(metadata.paragraphIndex ?? ""), String(metadata.chunkIndex ?? ""),
      document.pageContent.slice(0, 160),
    ];
    const sourceId = typeof metadata.evidenceId === "string"
      ? metadata.evidenceId
      : stableId(prefix === "S" ? "EVS" : "EV", ...locationParts);
    const reference: EvidenceReference = {
      sourceId,
      version: typeof metadata.version === "number" ? metadata.version : 1,
      documentId: metadata.documentId ? String(metadata.documentId) : null,
      fileName: String(metadata.fileName ?? "Unknown source"),
      documentType: String(metadata.docType ?? "unknown"),
      sectionTitle: metadata.sectionTitle ? String(metadata.sectionTitle) : null,
      chunkIndex: typeof metadata.chunkIndex === "number" ? metadata.chunkIndex : null,
      pageNumber: typeof metadata.pageNumber === "number" ? metadata.pageNumber : null,
      paragraphIndex: typeof metadata.paragraphIndex === "number" ? metadata.paragraphIndex : null,
      worksheetName: metadata.sheetName || metadata.worksheetName ? String(metadata.sheetName ?? metadata.worksheetName) : null,
      tableId: metadata.tableId ? String(metadata.tableId) : null,
      cellRange: metadata.tableRange || metadata.range || metadata.cellRange ? String(metadata.tableRange ?? metadata.range ?? metadata.cellRange) : null,
      rowIndex: typeof metadata.rowIndex === "number" ? metadata.rowIndex : null,
      requirementIds: Array.isArray(metadata.requirementIds)
        ? metadata.requirementIds.map(String)
        : [],
      excerpt: document.pageContent.slice(0, 300) || null,
      sourceText: document.pageContent,
    };
    const preciseLocation = [reference.worksheetName, reference.tableId, reference.cellRange, typeof reference.rowIndex === "number" ? `row ${reference.rowIndex}` : null, reference.pageNumber ? `page ${reference.pageNumber}` : null, reference.sectionTitle].filter(Boolean).join(" | ");
    const block = `[${sourceId}] ${reference.fileName} | ${preciseLocation || "Document-level source"}\n${document.pageContent}`;
    if (length + block.length > maxCharacters) break;
    references.push(reference);
    blocks.push(block);
    length += block.length;
  }
  return { text: blocks.join("\n\n"), references };
}

/** Turns explicit HITL inputs into citeable, checkpoint-safe provenance records. */
export function buildDecisionEvidenceContext(
  userAnswers: Record<string, string> = {},
  gapDecisions: Record<string, GapDecision> = {},
  gaps: ProposalGap[] = [],
): EvidenceContext {
  const references: EvidenceReference[] = [];
  const blocks: string[] = [];
  const gapByQuestion = new Map(gaps.filter(gap => gap.question).map(gap => [gap.question!, gap]));
  const add = (key: string, text: string, requirementIds: string[], fileName: string) => {
    const value = text.trim();
    if (!value) return;
    const sourceId = stableId("EVH", "proposal_decision", key, value);
    const reference: EvidenceReference = {
      sourceId, version: 1, documentId: null,
      fileName,
      documentType: "proposal_decision", sectionTitle: key, chunkIndex: null, pageNumber: null, paragraphIndex: null,
      worksheetName: null, tableId: null, cellRange: null, rowIndex: null,
      requirementIds: [...new Set(requirementIds)], excerpt: value.slice(0, 500),
      sourceText: value,
    };
    references.push(reference);
    blocks.push(`[${sourceId}] ${reference.fileName} | ${key}\n${value}`);
  };
  for (const [question, answer] of Object.entries(userAnswers)) {
    add(question, answer, gapByQuestion.get(question)?.requirementIds ?? [], "Recorded manager clarification responses");
  }
  const gapById = new Map(gaps.map(gap => [gap.id, gap]));
  for (const [gapId, decision] of Object.entries(gapDecisions)) {
    if (!decision.resolution?.trim()) continue;
    add(`${gapId} | ${decision.handling}`, decision.resolution, gapById.get(gapId)?.requirementIds ?? [], "Recorded proposal gap decisions");
  }
  return { text: blocks.join("\n\n"), references };
}

/** Restore evaluation text from the saved source catalog, never from generated prose. */
export function recoverEvaluationEvidence(references: EvidenceReference[], context?: EvidenceContext, answers: Record<string, string> = {}): EvidenceReference[] {
  const catalog = new Map((context?.references ?? []).map(e => [e.sourceId, e]));
  const textById = new Map<string, string>();
  const text = context?.text ?? '';
  const headers = [...text.matchAll(/^\[([^\]\r\n]+)\] ([^\r\n]*)\r?\n/gm)];
  for (let i = 0; i < headers.length; i++) {
    const h = headers[i];
    const reference = catalog.get(h[1]);
    if (!reference || !h[2].startsWith(`${reference.fileName} | `)) continue;
    const full = text.slice(h.index! + h[0].length, headers[i+1]?.index ?? text.length).trimEnd();
    if (full.length <= 80000 && reference.excerpt && full.startsWith(reference.excerpt)) textById.set(h[1], full);
  }
  const historicalAnswers = new Map(Object.entries(answers).map(([question, answer]) => [stableId('EVH', 'client_clarification', question, answer.trim()), answer.trim()]));
  return references.map(reference => {
    const answer = historicalAnswers.get(reference.sourceId);
    if (answer && !reference.documentId && reference.documentType === 'client_clarification' && reference.fileName === 'Recorded client clarifications') {
      return { ...reference, version: (reference.version ?? 1) + 1, documentType: 'proposal_decision', fileName: 'Recorded manager clarification responses', sourceText: answer };
    }
    const full = reference.sourceText ?? catalog.get(reference.sourceId)?.sourceText ?? textById.get(reference.sourceId);
    return full ? { ...reference, sourceText: full } : reference;
  });
}
