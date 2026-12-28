import type { ProposalDraft } from "@/lib/workflow/state";
import type { ProposalBlock } from "./structured-content";

export type EditorialFindingCode = "generic_language" | "repetition" | "cross_section_conflict" | "semantic_format" | "editor_instruction" | "structured_output" | "section_ownership";
export type EditorialSeverity = "blocking" | "warning";

export interface EditorialFinding {
  id: string;
  code: EditorialFindingCode;
  severity: EditorialSeverity;
  sectionKeys: string[];
  blockLocations: string[];
  excerpt: string;
  explanation: string;
  suggestedAction: string;
  /** Full content signature: decisions expire if any affected block changes. */
  fingerprint?: string;
  snippets?: Array<{ location: string; text: string }>;
}

export interface EditorialScorecard {
  version: "release3-editorial-v1";
  total: number;
  dimensions: {
    specificity: number;
    consistency: number;
    concision: number;
    readability: number;
    commercialPresentation: number;
  };
}

export interface EditorialReviewReport {
  version: "release3-editorial-v1";
  findings: EditorialFinding[];
  scorecard: EditorialScorecard;
  blocking: boolean;
  targetedSectionKeys: string[];
}

export interface EditorialCycleState {
  completed: number;
  maximum: number;
  limitReached: boolean;
}

const GENERIC_PATTERNS = [
  /\bstate[- ]of[- ]the[- ]art\b/i,
  /\bworld[- ]class\b/i,
  /\bbest[- ]in[- ]class\b/i,
  /\bseamless(?:ly)?\b/i,
  /\brobust and scalable\b/i,
  /\bleverage(?:s|d|ing)? (?:our |the )?expertise\b/i,
  /\bdrive (?:business )?value\b/i,
];

const EDITOR_COMMAND = /^\s*(?:keep|remove|rewrite|revise|replace|move|consolidate|shorten|expand|do not|don't|ensure that)\b/i;
const PURPOSEFUL_SECTION_PAIRS = [
  /executive.*(?:understanding|solution|scope)/i,
  /(?:understanding|requirement).*(?:scope|functional|module|solution)/i,
  /scope.*(?:functional|module)/i,
];

function purposefulOverlap(left: string, right: string): boolean {
  const pair = `${left} ${right}`;
  return PURPOSEFUL_SECTION_PAIRS.some((pattern) => pattern.test(pair));
}

function textOf(block: ProposalBlock): string {
  switch (block.type) {
    case "paragraph": return block.text;
    case "bullets": return block.items.join(" ");
    case "table": return [block.title ?? "", ...block.headers, ...block.rows.flat()].join(" ");
    case "requirements": return block.items.flatMap((item) => [item.requirement, item.response]).join(" ");
    case "risks": return block.items.flatMap((item) => [item.risk, item.impact, item.mitigation]).join(" ");
    case "milestones": return block.items.flatMap((item) => [item.phase, item.timing, ...item.deliverables, ...item.dependencies]).join(" ");
    case "assumptions": return block.items.map((item) => item.statement).join(" ");
    case "commercial": return [block.pendingReason ?? "", ...block.tables.flatMap((table) => [table.title, ...table.headers, ...table.rows.flat()])].join(" ");
  }
}

function words(text: string): Set<string> {
  return new Set(text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((word) => word.length > 3));
}

function overlap(left: Set<string>, right: Set<string>): number {
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / Math.max(1, Math.min(left.size, right.size));
}

function stableId(code: EditorialFindingCode, locations: string[], excerpt: string): string {
  let hash = 0x811c9dc5;
  for (const character of `${code}|${locations.join("|")}|${excerpt.toLowerCase()}`) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `ED-${hash.toString(16).padStart(8, "0").toUpperCase()}`;
}

function durationClaims(text: string): string[] {
  return text.split(/[.!?;\n]+/).filter((sentence) => /\b(delivery|implementation|timeline|schedule|duration)\b/i.test(sentence))
    .flatMap((sentence) => [...sentence.matchAll(/\b(\d+(?:\.\d+)?)[\s-]*(business[\s-]+)?(day|week|month|year)s?\b/gi)])
    .map((match) => `${match[1]} ${match[3].toLowerCase()}`);
}

export function evaluateEditorialQuality(draft: ProposalDraft, scope?: { sectionKeys: string[]; previous: EditorialReviewReport }): EditorialReviewReport {
  const affected = scope ? new Set(scope.sectionKeys) : null;
  const findings: EditorialFinding[] = scope ? scope.previous.findings.filter(f => !f.sectionKeys.some(key => affected!.has(key)) && f.code !== "cross_section_conflict") : [];
  const narratives: Array<{ sectionKey: string; location: string; text: string; words: Set<string> }> = [];
  const durations = new Map<string, Array<{ sectionKey: string; location: string; excerpt: string }>>();
  const add = (finding: Omit<EditorialFinding, "id">) => findings.push({
    ...finding,
    id: stableId(finding.code, finding.blockLocations, finding.excerpt),
  });

  for (const [sectionKey, section] of Object.entries(draft)) {
    (section.blocks ?? []).forEach((block, blockIndex) => {
      const text = textOf(block).replace(/\s+/g, " ").trim();
      if (!text) return;
      const location = `${sectionKey}.blocks[${blockIndex}]`;
      const excerpt = text.slice(0, 240);
      if ((!affected || affected.has(sectionKey)) && EDITOR_COMMAND.test(text)) add({
        code: "editor_instruction", severity: "blocking", sectionKeys: [sectionKey], blockLocations: [location], excerpt,
        explanation: "Reviewer or editor instructions appear in client-facing proposal content.",
        suggestedAction: "Replace the instruction with final client-facing wording before approval or export.",
      });
      if ((!affected || affected.has(sectionKey)) && /^[\[{]/.test(text) && /"(?:type|items|blocks|RevisedContent)"\s*:/.test(text)) add({
        code: "structured_output", severity: "blocking", sectionKeys: [sectionKey], blockLocations: [location], excerpt,
        explanation: "Raw structured output appears in client-facing proposal content.",
        suggestedAction: "Convert the structured value into its proper proposal block before approval or export.",
      });
      if ((!affected || affected.has(sectionKey)) && /assumption|dependenc|exclusion/i.test(`${sectionKey} ${section.title}`) && block.type === "paragraph" && /\b(?:milestone|schedule|implementation approach|solution architecture|functional module|integration description|service target|migration volume)\b/i.test(text)) add({
        code: "section_ownership", severity: "warning", sectionKeys: [sectionKey], blockLocations: [location], excerpt,
        explanation: "The assumptions register contains delivery or solution narrative that belongs in another proposal section.",
        suggestedAction: "Keep only genuine assumptions, dependencies, exclusions, and unresolved discovery items here; move narrative to its owning section.",
      });
      if ((!affected || affected.has(sectionKey)) && GENERIC_PATTERNS.some((pattern) => pattern.test(text))) add({
        code: "generic_language", severity: "warning", sectionKeys: [sectionKey], blockLocations: [location], excerpt,
        explanation: `The phrase “${GENERIC_PATTERNS.map(pattern => text.match(pattern)?.[0]).filter(Boolean).join("”, “")}” in ${section.title} asserts quality without a supported mechanism or outcome.`,
        suggestedAction: "Replace the generic phrase with a supported requirement, concrete approach, measurable condition, or remove it.",
      });
      if ((!affected || affected.has(sectionKey)) && /\b(?:percent|percentage|discount|margin|contingency)\b[^\n]{0,40}\b0\.\d+\b|\b0\.\d+\b[^\n]{0,40}\b(?:percent|percentage)\b/i.test(text)) add({
        code: "semantic_format", severity: "warning", sectionKeys: [sectionKey], blockLocations: [location], excerpt,
        explanation: "A percentage-like value is displayed as a decimal and may be misread in client-facing content.",
        suggestedAction: "Render the value with a percent sign while preserving the underlying deterministic value.",
      });
      const tokenSet = words(text);
      if (tokenSet.size >= 10) narratives.push({ sectionKey, location, text, words: tokenSet });
      for (const duration of durationClaims(text)) (durations.get(duration) ?? durations.set(duration, []).get(duration)!).push({ sectionKey, location, excerpt });
    });
  }

  for (let index = 0; index < narratives.length; index += 1) {
    for (let compare = 0; compare < index; compare += 1) {
      const left = narratives[compare];
      const right = narratives[index];
      const similarity = overlap(left.words, right.words);
      const intentionalRelationship = purposefulOverlap(`${left.sectionKey} ${draft[left.sectionKey].title}`, `${right.sectionKey} ${draft[right.sectionKey].title}`);
      if ((!affected || affected.has(left.sectionKey) || affected.has(right.sectionKey)) && left.sectionKey !== right.sectionKey && similarity >= (intentionalRelationship ? 0.96 : 0.82)) add({
        code: "repetition", severity: "warning", sectionKeys: [left.sectionKey, right.sectionKey], blockLocations: [left.location, right.location], excerpt: right.text.slice(0, 240),
        explanation: `The passage in ${draft[right.sectionKey].title} substantially repeats ${draft[left.sectionKey].title}; review section ownership and traceability before removing detail.`,
        suggestedAction: "Retain purposeful summary/detail or requirement traceability. Consolidate only genuinely duplicated prose in the section that owns the detail.",
      });
    }
  }

  const deliveryDurations = [...durations.entries()].filter(([, claims]) => claims.some((claim) => /summary|scope|delivery|timeline|plan/i.test(claim.sectionKey)));
  if (deliveryDurations.length > 1) {
    const claims = deliveryDurations.flatMap(([, entries]) => entries);
    add({
      code: "cross_section_conflict", severity: "blocking", sectionKeys: [...new Set(claims.map((claim) => claim.sectionKey))],
      blockLocations: [...new Set(claims.map((claim) => claim.location))], excerpt: deliveryDurations.map(([duration]) => duration).join(" versus "),
      explanation: "Material delivery durations disagree across client-facing sections.",
      suggestedAction: "Use the authorized delivery duration consistently, or label alternatives and dependencies explicitly.",
    });
  }

  const unique = deduplicateEditorialFindings(findings.map(finding => {
    const snippets = finding.blockLocations.map(location => {
      const match = /^(.*)\.blocks\[(\d+)\]$/.exec(location);
      const block = match && draft[match[1]]?.blocks?.[Number(match[2])];
      return { location, text: block ? textOf(block) : "" };
    });
    const fingerprint = JSON.stringify(snippets.map(s => [s.location, s.text]).sort());
    return { ...finding, snippets, fingerprint };
  }));
  findings.splice(0, findings.length, ...unique);
  const deductions = {
    specificity: findings.filter((item) => item.code === "generic_language").length * 4,
    consistency: findings.filter((item) => item.code === "cross_section_conflict").length * 10,
    concision: findings.filter((item) => item.code === "repetition").length * 4,
    readability: findings.filter((item) => ["generic_language", "editor_instruction", "structured_output", "section_ownership"].includes(item.code)).length * 2,
    commercialPresentation: findings.filter((item) => item.code === "semantic_format").length * 5,
  };
  const dimensions = {
    specificity: Math.max(0, 20 - deductions.specificity), consistency: Math.max(0, 20 - deductions.consistency),
    concision: Math.max(0, 20 - deductions.concision), readability: Math.max(0, 20 - deductions.readability),
    commercialPresentation: Math.max(0, 20 - deductions.commercialPresentation),
  };
  return {
    version: "release3-editorial-v1", findings,
    scorecard: { version: "release3-editorial-v1", total: Object.values(dimensions).reduce((sum, value) => sum + value, 0), dimensions },
    blocking: findings.some((finding) => finding.severity === "blocking"),
    targetedSectionKeys: [...new Set(findings.flatMap((finding) => finding.sectionKeys))],
  };
}

export function advanceEditorialCycle(current: EditorialCycleState | undefined, maximum = 2): EditorialCycleState {
  const safeMaximum = Math.max(1, Math.floor(current?.maximum ?? maximum));
  const completed = Math.min(safeMaximum, Math.max(0, current?.completed ?? 0) + 1);
  return { completed, maximum: safeMaximum, limitReached: completed >= safeMaximum };
}

export function canRunEditorialCorrection(current: EditorialCycleState | undefined, maximum = 2): boolean {
  return (current?.completed ?? 0) < Math.max(1, Math.floor(current?.maximum ?? maximum));
}

/** Collapse identical content per section pair, retaining every affected location. */
export function deduplicateEditorialFindings(findings: EditorialFinding[]): EditorialFinding[] {
  const groups = new Map<string, EditorialFinding>();
  for (const finding of findings) {
    const texts = [...new Set((finding.snippets?.map(s => s.text) || [finding.excerpt]).map(t => t.toLowerCase().replace(/\s+/g, " ").trim()))].sort();
    const key = JSON.stringify([finding.code, [...finding.sectionKeys].sort(), texts]);
    const previous = groups.get(key);
    if (!previous) groups.set(key, { ...finding, id: stableId(finding.code, [...finding.sectionKeys].sort(), texts.join("|")) });
    else {
      previous.blockLocations = [...new Set([...previous.blockLocations, ...finding.blockLocations])];
      previous.snippets = [...new Map([...(previous.snippets || []), ...(finding.snippets || [])].map(s => [s.location, s])).values()];
      previous.fingerprint = JSON.stringify(previous.snippets.map(s => [s.location, s.text]).sort());
      if (finding.severity === "blocking") previous.severity = "blocking";
    }
  }
  return [...groups.values()];
}
