import { z } from "zod";
import type { CostingSourceTable } from "@/lib/costing/commercial-costing.repository";

export const evidenceReferenceSchema = z.object({
  sourceId: z.string().min(1),
  version: z.number().int().positive(),
  documentId: z.string().nullable(),
  fileName: z.string().min(1),
  documentType: z.string().min(1),
  sectionTitle: z.string().nullable(),
  chunkIndex: z.number().int().nonnegative().nullable(),
  pageNumber: z.number().int().positive().nullable(),
  paragraphIndex: z.number().int().nonnegative().nullable(),
  worksheetName: z.string().nullable(),
  tableId: z.string().nullable(),
  cellRange: z.string().nullable(),
  rowIndex: z.number().int().nonnegative().nullable(),
  requirementIds: z.array(z.string()),
  excerpt: z.string().max(2000).nullable(),
  sourceText: z.string().max(80000).optional(),
});

export type EvidenceReference = z.infer<typeof evidenceReferenceSchema>;

const groundedBlockFields = {
  evidenceIds: z.array(z.string()),
  requirementIds: z.array(z.string()),
};

export const proposalBlockSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("paragraph"),
    text: z.string().min(1).max(1800),
    ...groundedBlockFields,
  }),
  z.object({
    type: z.literal("bullets"),
    items: z.array(z.string().min(1).max(500)).min(1).max(12),
    ...groundedBlockFields,
  }),
  z.object({
    type: z.literal("table"),
    title: z.string().max(160).nullable(),
    headers: z.array(z.string().max(120)).min(1).max(10),
    rows: z.array(z.array(z.string().max(800))).max(100),
    ...groundedBlockFields,
  }),
  z.object({
    type: z.literal("requirements"),
    items: z.array(z.object({
      id: z.string().min(1),
      requirement: z.string().min(1).max(800),
      response: z.string().min(1).max(1000),
      status: z.enum(["confirmed", "proposed", "assumption", "clarification", "excluded"]),
      evidenceIds: z.array(z.string()),
    })).min(1).max(50),
  }),
  z.object({
    type: z.literal("risks"),
    items: z.array(z.object({
      risk: z.string().min(1).max(500),
      impact: z.string().min(1).max(500),
      mitigation: z.string().min(1).max(700),
      owner: z.string().max(120).nullable(),
      evidenceIds: z.array(z.string()),
    })).min(1).max(30),
  }),
  z.object({
    type: z.literal("milestones"),
    items: z.array(z.object({
      phase: z.string().min(1).max(160),
      timing: z.string().min(1).max(120),
      deliverables: z.array(z.string().min(1).max(600)).min(1).max(10),
      dependencies: z.array(z.string().min(1).max(600)).max(10),
      evidenceIds: z.array(z.string()),
    })).min(1).max(30),
  }),
  z.object({
    type: z.literal("assumptions"),
    items: z.array(z.object({
      statement: z.string().min(1).max(700),
      category: z.enum(["assumption", "exclusion", "dependency", "clarification"]),
      evidenceIds: z.array(z.string()),
    })).min(1).max(30),
  }),
  z.object({
    type: z.literal("commercial"),
    sourceFileName: z.string().nullable(),
    tables: z.array(z.object({
      tableId: z.string(),
      title: z.string(),
      sheetName: z.string(),
      range: z.string().nullable(),
      headers: z.array(z.string()),
      rows: z.array(z.array(z.string())),
    })),
    pendingReason: z.string().nullable(),
  }),
]);

export type ProposalBlock = z.infer<typeof proposalBlockSchema>;

export const structuredProposalSectionSchema = z.object({
  title: z.string().min(1).max(160),
  summary: z.string().max(1200).nullable(),
  blocks: z.array(proposalBlockSchema).min(1).max(30),
  evidence: z.array(evidenceReferenceSchema).max(80),
});

/** The model selects citations; source text is restored from the trusted catalog. */
export const generatedProposalSectionSchema = structuredProposalSectionSchema.extend({
  evidence: z.array(evidenceReferenceSchema.omit({ sourceText: true })).max(80),
});

export type StructuredProposalSection = z.infer<typeof structuredProposalSectionSchema>;

export function costingToCommercialBlock(
  sourceFileName: string | undefined,
  tables: CostingSourceTable[],
): ProposalBlock {
  return {
    type: "commercial",
    sourceFileName: sourceFileName ?? null,
    tables: tables.map((table) => ({
      tableId: table.tableId,
      title: table.tableName || table.sheetName,
      sheetName: table.sheetName,
      range: table.range,
      headers: [...table.headers],
      rows: table.rows.map((row) => [...row]),
    })),
    pendingReason: null,
  };
}

export function normalizeAndValidateSection(
  input: unknown,
  options: { maxWords?: number } = {},
): StructuredProposalSection {
  const section = structuredProposalSectionSchema.parse(input);
  const maxWords = options.maxWords ?? 900;
  const seen = new Set<string>();
  const blocks = section.blocks.filter((block) => {
    const text = JSON.stringify(block).toLowerCase().replace(/\s+/g, " ");
    if (seen.has(text)) return false;
    seen.add(text);
    return true;
  });
  const knownEvidence = new Set(section.evidence.map((item) => item.sourceId));
  for (const block of blocks) {
    if ("evidenceIds" in block) {
      for (const id of block.evidenceIds) {
        if (!knownEvidence.has(id)) throw new Error(`Unknown evidence reference: ${id}`);
      }
    }
  }
  const normalized = { ...section, blocks };
  if (countVisibleSectionWords(normalized) <= maxWords) return normalized;
  return compactSectionToWordBudget(normalized, maxWords);
}

/**
 * Deterministic safety net: keep complete structured blocks in order until the
 * configured budget is reached. The prompt is still responsible for concise
 * drafting; this guard prevents an overlong model response from stopping the run.
 */
export function compactSectionToWordBudget(
  section: StructuredProposalSection,
  maxWords: number,
): StructuredProposalSection {
  const kept: ProposalBlock[] = [];
  for (const block of section.blocks) {
    const candidate = { ...section, blocks: [...kept, block] };
    if (countVisibleSectionWords(candidate) <= maxWords) kept.push(block);
  }
  if (kept.length === 0) {
    throw new Error(`Section "${section.title}" cannot fit within ${maxWords} words without splitting its first structured block.`);
  }
  const usedIds = new Set(kept.flatMap(collectEvidenceIds));
  return {
    ...section,
    blocks: kept,
    evidence: section.evidence.filter((item) => usedIds.has(item.sourceId)),
  };
}

function collectEvidenceIds(block: ProposalBlock): string[] {
  switch (block.type) {
    case "paragraph":
    case "bullets":
    case "table":
      return block.evidenceIds;
    case "requirements":
    case "risks":
    case "milestones":
    case "assumptions":
      return block.items.flatMap((item) => item.evidenceIds);
    case "commercial":
      return [];
  }
}

function visibleBlockText(block: ProposalBlock): string[] {
  switch (block.type) {
    case "paragraph":
      return [block.text];
    case "bullets":
      return block.items;
    case "table":
      return [block.title ?? "", ...block.headers, ...block.rows.flat()];
    case "requirements":
      return block.items.flatMap((item) => [item.id, item.requirement, item.response, item.status]);
    case "risks":
      return block.items.flatMap((item) => [item.risk, item.impact, item.mitigation, item.owner ?? ""]);
    case "milestones":
      return block.items.flatMap((item) => [item.phase, item.timing, ...item.deliverables, ...item.dependencies]);
    case "assumptions":
      return block.items.flatMap((item) => [item.category, item.statement]);
    case "commercial":
      return block.tables.flatMap((table) => [table.title, ...table.headers, ...table.rows.flat()]);
  }
}

export function countVisibleSectionWords(
  section: Pick<StructuredProposalSection, "summary" | "blocks">,
): number {
  return [section.summary ?? "", ...section.blocks.flatMap(visibleBlockText)]
    .join(" ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

/**
 * Replaces model-returned evidence metadata with records from the trusted
 * retrieval catalog. The model chooses citation IDs; it never authors source
 * metadata. This also validates citations nested inside typed blocks.
 */
export function materializeAuthoritativeEvidence(
  input: StructuredProposalSection,
  catalog: EvidenceReference[],
): StructuredProposalSection {
  const catalogById = new Map(catalog.map((item) => [item.sourceId, item]));
  const keepKnown = (ids: string[]) => Array.from(new Set(ids.filter((id) => catalogById.has(id))));
  const blocks = input.blocks.map((block): ProposalBlock => {
    switch (block.type) {
      case "paragraph":
      case "bullets":
      case "table":
        return { ...block, evidenceIds: keepKnown(block.evidenceIds) };
      case "requirements":
      case "risks":
      case "milestones":
      case "assumptions":
        return { ...block, items: block.items.map((item) => ({ ...item, evidenceIds: keepKnown(item.evidenceIds) })) } as ProposalBlock;
      case "commercial":
        return block;
    }
  });
  const citedIds = Array.from(new Set(blocks.flatMap(collectEvidenceIds)));
  const evidence = citedIds.map((id) => catalogById.get(id)!);
  return { ...input, blocks, evidence };
}
