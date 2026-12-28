import { NextRequest, NextResponse } from "next/server";
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  AlignmentType,
  Header,
  Footer,
  PageNumber,
  PageBreak,
  ShadingType,
  VerticalAlign,
  TableLayoutType,
} from "docx";
import type { ProposalBlock, StructuredProposalSection } from "@/lib/proposal/structured-content";
import { collectProposalEvidence, finalizeProposalDraft } from "@/lib/proposal/proposal-quality";
import { evaluateProposalQuality, type NormalizedRequirement, type ProposalQualityReport } from "@/lib/proposal/quality-gate";
import { evaluateEditorialQuality, type EditorialReviewReport } from "@/lib/proposal/editorial-review";
import type { ProposalDraft, ProposalSection } from "@/lib/workflow/state";

export type ProposalExportMode = "draft" | "final";

export const INTERNAL_DRAFT_WATERMARK = "INTERNAL DRAFT — NOT FOR CLIENT DELIVERY";

export function resolveExportMode(rawMode: string | null): ProposalExportMode | null {
  if (rawMode === null || rawMode === "" || rawMode === "draft") return "draft";
  if (rawMode === "final") return "final";
  return null;
}

export function buildExportFilename(proposalId: string, mode: ProposalExportMode): string {
  const safeId = proposalId.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "proposal";
  const suffix = mode === "final" ? "FINAL" : "INTERNAL-DRAFT";
  return `proposal-${safeId}-${suffix}.docx`;
}

export interface BuildProposalDocxInput {
  proposalId: string;
  proposal: string | ProposalDraft;
  mode: ProposalExportMode;
  proposalTitle: string;
  clientName: string;
  supplierName?: string;
  version: string;
  generatedDate: string;
  managerApproved: boolean;
  qualityReport: ProposalQualityReport | null;
  editorialReview: EditorialReviewReport | null;
}

type MarkdownBlock =
  | { type: "heading"; level: number; text: string }
  | { type: "paragraph"; text: string }
  | { type: "bullet"; text: string; level: number }
  | { type: "number"; text: string; level: number }
  | { type: "table"; rows: string[][] };

function parseInlineMarkdown(text: string): TextRun[] {
  const runs: TextRun[] = [];

  // Supports:
  // **bold**
  // __bold__
  // *italic*
  // _italic_
  // `inline code`

  const regex =
    /(\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_|`[^`]+`)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      runs.push(
        new TextRun({
          text: text.substring(lastIndex, match.index),
        })
      );
    }

    const token = match[0];

    if (
      (token.startsWith("**") && token.endsWith("**")) ||
      (token.startsWith("__") && token.endsWith("__"))
    ) {
      runs.push(
        new TextRun({
          text: token.slice(2, -2),
          bold: true,
        })
      );
    } else if (
      (token.startsWith("*") && token.endsWith("*")) ||
      (token.startsWith("_") && token.endsWith("_"))
    ) {
      runs.push(
        new TextRun({
          text: token.slice(1, -1),
          italics: true,
        })
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      runs.push(
        new TextRun({
          text: token.slice(1, -1),
          font: "Courier New",
        })
      );
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    runs.push(
      new TextRun({
        text: text.substring(lastIndex),
      })
    );
  }

  return runs.length
    ? runs
    : [
      new TextRun({
        text,
      }),
    ];
}

function parseMarkdown(content: string): MarkdownBlock[] {
  const lines = content.replace(/\r\n/g, "\n").split("\n");

  const blocks: MarkdownBlock[] = [];

  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Empty line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);

    if (headingMatch) {
      blocks.push({
        type: "heading",
        level: headingMatch[1].length,
        text: headingMatch[2].trim(),
      });

      i++;
      continue;
    }

    // Markdown table
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/.test(
        lines[i + 1]
      )
    ) {
      const rows: string[][] = [];

      rows.push(parseTableRow(line));

      i += 2;

      while (i < lines.length && lines[i].includes("|")) {
        rows.push(parseTableRow(lines[i]));
        i++;
      }

      blocks.push({
        type: "table",
        rows,
      });

      continue;
    }

    // Bullet
    // const bulletMatch = line.match(/^(\s*)[-*+]\s+(.+)$/);
    const bulletMatch = line.match(/^(\s*)[-*+]\s+(.+)$/);

    if (bulletMatch) {
      const level = Math.floor(bulletMatch[1].length / 2);

      blocks.push({
        type: "bullet",
        text: bulletMatch[2],
        level,
      });

      i++;
      continue;
    }

    // Numbered list
    // const numberMatch = line.match(/^(\s*)\d+\.\s+(.+)$/);
    // const numberMatch = line.match(/^(\s*)\d+\.\s+(.+)$/);
    const numberMatch = line.match(/^(\s*)\d+\.\s+(.+)$/);

    if (numberMatch) {
      const level = Math.floor(numberMatch[1].length / 2);

      blocks.push({
        type: "number",
        text: numberMatch[2],
        level,
      });

      i++;
      continue;
    }

    // Normal paragraph.
    // Combine consecutive normal lines into one paragraph.
    const paragraphLines = [line.trim()];
    i++;

    // while (
    //   i < lines.length &&
    //   lines[i].trim() &&
    //   !/^#{1,6}\s+/.test(lines[i]) &&
    //   !/^\s*[-*+]\s+/.test(lines[i]) &&
    //   !/^\s*\d+\.\s+/.test(lines[i])
    // ) {
    //   paragraphLines.push(lines[i].trim());
    //   i++;
    // }

    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^#{1,6}\s+/.test(lines[i]) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paragraphLines.push(lines[i].trim());
      i++;
    }

    blocks.push({
      type: "paragraph",
      text: paragraphLines.join(" "),
    });
  }

  return blocks;
}

function parseTableRow(line: string): string[] {
  let value = line.trim();

  if (value.startsWith("|")) {
    value = value.substring(1);
  }

  if (value.endsWith("|")) {
    value = value.substring(0, value.length - 1);
  }

  return value.split("|").map((cell) => cell.trim());
}

function headingLevel(level: number) {
  switch (level) {
    case 1:
      return HeadingLevel.HEADING_1;
    case 2:
      return HeadingLevel.HEADING_2;
    case 3:
      return HeadingLevel.HEADING_3;
    case 4:
      return HeadingLevel.HEADING_4;
    case 5:
      return HeadingLevel.HEADING_5;
    case 6:
      return HeadingLevel.HEADING_6;
    default:
      return HeadingLevel.HEADING_1;
  }
}

// function createMarkdownParagraph(
//   block: MarkdownBlock
// ): Paragraph {
//   switch (block.type) {
//     case "heading":
//       return new Paragraph({
//         heading: headingLevel(block.level),
//         children: parseInlineMarkdown(block.text),
//         spacing: {
//           before: 200,
//           after: 100,
//         },
//       });

//     case "bullet":
//       return new Paragraph({
//         children: parseInlineMarkdown(block.text),
//         bullet: {
//           level: block.level,
//         },
//         spacing: {
//           after: 80,
//         },
//       });

//     case "number":
//       return new Paragraph({
//         children: parseInlineMarkdown(block.text),
//         numbering: {
//           reference: "proposal-numbering",
//           level: block.level,
//         },
//         spacing: {
//           after: 80,
//         },
//       });

//     case "paragraph":
//     default:
//       return new Paragraph({
//         children: parseInlineMarkdown(block.text),
//         spacing: {
//           after: 120,
//         },
//       });
//   }
// }

function createMarkdownParagraph(
  block: Exclude<MarkdownBlock, { type: "table" }>
): Paragraph {
  switch (block.type) {
    case "heading":
      return new Paragraph({
        heading: headingLevel(block.level),
        children: parseInlineMarkdown(block.text),
        spacing: {
          before: 200,
          after: 100,
        },
      });

    case "bullet":
      return new Paragraph({
        children: parseInlineMarkdown(block.text),
        bullet: {
          level: block.level,
        },
        spacing: {
          after: 80,
        },
      });

    case "number":
      return new Paragraph({
        children: parseInlineMarkdown(block.text),
        numbering: {
          reference: "proposal-numbering",
          level: block.level,
        },
        spacing: {
          after: 80,
        },
      });

    case "paragraph":
      return new Paragraph({
        children: parseInlineMarkdown(block.text),
        spacing: {
          after: 120,
        },
      });
  }
}

function createMarkdownTable(rows: string[][]): Table {
  const columnCount = Math.max(
    ...rows.map((row) => row.length)
  );

  const longest = Array.from({ length: columnCount }, (_, column) =>
    Math.max(4, ...rows.map((row) => stripMarkdown(row[column] ?? "").length)),
  );
  const totalWeight = longest.reduce((sum, value) => sum + Math.min(value, 48), 0);
  const minimum = columnCount >= 6 ? 720 : 1080;
  const available = 9360 - (minimum * columnCount);
  const columnWidths = longest.map((value) => minimum + Math.floor(available * Math.min(value, 48) / totalWeight));
  columnWidths[columnWidths.length - 1] += 9360 - columnWidths.reduce((sum, value) => sum + value, 0);

  const tableRows = rows.map((row, rowIndex) => {
    const cells = Array.from(
      { length: columnCount },
      (_, index) => row[index] ?? ""
    );

    return new TableRow({
      tableHeader: rowIndex === 0,
      cantSplit: rowIndex === 0 || cells.join(" ").length < 600,
      children: cells.map(
        (cell, columnIndex) =>
          new TableCell({
            verticalAlign: VerticalAlign.TOP,
            margins: { top: 80, bottom: 80, left: 100, right: 100 },
            width: { size: columnWidths[columnIndex], type: WidthType.DXA },
            children: [
              new Paragraph({
                children: [
                  new TextRun({
                    text: stripMarkdown(cell),
                    bold: rowIndex === 0,
                    size: 18,
                  }),
                ],
              }),
            ],
            shading:
              rowIndex === 0
                ? {
                  fill: "D9EAF7",
                  type: ShadingType.CLEAR,
                }
                : undefined,
          })
      ),
    });
  });

  return new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths,
    layout: TableLayoutType.FIXED,
    rows: tableRows,
    borders: {
      top: {
        style: BorderStyle.SINGLE,
        size: 1,
      },
      bottom: {
        style: BorderStyle.SINGLE,
        size: 1,
      },
      left: {
        style: BorderStyle.SINGLE,
        size: 1,
      },
      right: {
        style: BorderStyle.SINGLE,
        size: 1,
      },
      insideHorizontal: {
        style: BorderStyle.SINGLE,
        size: 1,
      },
      insideVertical: {
        style: BorderStyle.SINGLE,
        size: 1,
      },
    },
  });
}

function stripMarkdown(text: string): string {
  return text
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/__(.*?)__/g, "$1")
    .replace(/\*(.*?)\*/g, "$1")
    .replace(/_(.*?)_/g, "$1")
    .replace(/`(.*?)`/g, "$1")
    .trim();
}

function renderMarkdown(content: string): (
  | Paragraph
  | Table
)[] {
  const blocks = parseMarkdown(content);

  const elements: (Paragraph | Table)[] = [];

  for (const block of blocks) {
    if (block.type === "table") {
      elements.push(createMarkdownTable(block.rows));
    } else {
      elements.push(createMarkdownParagraph(block));
    }
  }

  return elements;
}

export function createDataTable(headers: string[], rows: string[][]): Table {
  return createMarkdownTable([headers, ...rows]);
}

export function createStaticContents(entries: string[]): Paragraph[] {
  return entries.map((entry) => new Paragraph({
    children: [new TextRun({ text: entry, color: "1F4E79", size: 21 })],
    spacing: { after: 90 },
    indent: { left: 180 },
    keepNext: true,
  }));
}

export function clientFacingCommercialTitle(value: string): string {
  return value
    .replace(/^\d+[_\s-]*/, "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function numericValue(value: string): number | null {
  const normalized = value.replace(/[$,\s]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatCommercialCell(value: string, header: string, rowLabel: string): string {
  const numeric = numericValue(value);
  if (numeric === null) return value;
  const descriptor = `${header} ${rowLabel}`.toLowerCase();
  if (/percent|percentage|discount|margin|contingency|\b%\b/.test(descriptor) && numeric <= 1) {
    return `${(numeric * 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
  }
  if (/cost|price|fee|rate|monthly|annual|one-time|run|gross|amount/.test(descriptor)) {
    return `USD ${numeric.toLocaleString("en-US", { minimumFractionDigits: numeric % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
  }
  return numeric.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function formatCommercialRows(headers: string[], rows: string[][]): string[][] {
  return rows.map((row) => row.map((value, index) => formatCommercialCell(value, headers[index] ?? "", row[0] ?? "")));
}

/** Removes internal pricing mechanics that must never appear in a client document. */
export function clientFacingCommercialRows(rows: string[][]): string[][] {
  return rows.filter((row) => !/\btarget\s+(?:gross\s+)?margin\b|\bmargin\s+(?:target|percentage|percent|%)\b|\bimplementation\s+gross\b/i.test(row[0] ?? ""));
}

/** Removes internal calculation columns while retaining client-relevant quantities and prices. */
export function clientFacingCommercialTable(headers: string[], rows: string[][]): { headers: string[]; rows: string[][] } {
  const keep = headers.map((header, index) => ({ header, index }))
    .filter(({ header }) => !/^(?:base\s+cost|blended\s+rate|target\s+(?:gross\s+)?margin)$/i.test(header.trim()));
  return {
    headers: keep.map(({ header }) => header),
    rows: clientFacingCommercialRows(rows).map((row) => keep.map(({ index }) => row[index] ?? "")),
  };
}

function renderStructuredBlock(block: ProposalBlock): (Paragraph | Table)[] {
  switch (block.type) {
    case "paragraph": return renderMarkdown(block.text);
    case "bullets": return block.items.map((item) => new Paragraph({ children: parseInlineMarkdown(item), bullet: { level: 0 }, spacing: { after: 80 } }));
    case "table": return [...(block.title ? [new Paragraph({ children: [new TextRun({ text: block.title, bold: true })] })] : []), createDataTable(block.headers, block.rows)];
    case "requirements": return [createDataTable(["ID", "Requirement", "Response", "Status"], block.items.map((item) => [item.id, item.requirement, item.response, item.status]))];
    case "risks": return [createDataTable(["Risk", "Impact", "Mitigation", "Owner"], block.items.map((item) => [item.risk, item.impact, item.mitigation, item.owner ?? "Joint / TBC"]))];
    case "milestones": return [createDataTable(["Phase", "Timing", "Deliverables", "Dependencies"], block.items.map((item) => [item.phase, item.timing, item.deliverables.join("\n"), item.dependencies.join("\n")]))];
    case "assumptions": return [createDataTable(["Classification", "Statement"], block.items.map((item) => [item.category, item.statement]))];
    case "commercial":
      if (block.pendingReason) return [new Paragraph({ children: [new TextRun(block.pendingReason)] })];
      return block.tables.flatMap((table) => {
        const clientTable = clientFacingCommercialTable(table.headers, table.rows);
        return [
        new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: clientFacingCommercialTitle(table.title), bold: true })], spacing: { before: 220, after: 80 }, keepNext: true }),
        new Paragraph({ children: [new TextRun({ text: "Source: Approved commercial workbook", italics: true, color: "666666", size: 18 })], spacing: { after: 80 }, keepNext: true }),
        createDataTable(clientTable.headers, formatCommercialRows(clientTable.headers, clientTable.rows)),
      ];
      });
  }
}

function renderStructuredSection(section: StructuredProposalSection): (Paragraph | Table)[] {
  return section.blocks.flatMap(renderStructuredBlock);
}

function getSectionContent(section: unknown): string {
  if (!section) {
    return "";
  }

  if (typeof section === "string") {
    return section;
  }

  const candidate = section as ProposalSection;
  return typeof candidate.content === "string"
    ? candidate.content
    : "";
}

function createDraftHeaderBanner(proposalTitle: string): Header {
  return new Header({
    children: [
      new Paragraph({
        children: [
          new TextRun({
            text: `${INTERNAL_DRAFT_WATERMARK}  ·  ${proposalTitle}`,
            bold: true,
            color: "991B1B",
            size: 17,
          }),
        ],
        alignment: AlignmentType.CENTER,
        shading: { type: ShadingType.CLEAR, color: "auto", fill: "FEE2E2" },
        border: {
          top: { style: BorderStyle.SINGLE, size: 6, color: "DC2626", space: 4 },
          bottom: { style: BorderStyle.SINGLE, size: 6, color: "DC2626", space: 4 },
        },
        spacing: { after: 120 },
      }),
    ],
  });
}

function createDraftFooter(): Footer {
  return new Footer({
    children: [
      new Paragraph({
        children: [
          new TextRun({ text: `${INTERNAL_DRAFT_WATERMARK}  |  `, bold: true, color: "991B1B", size: 17 }),
          new TextRun({ children: ["Page ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES], color: "666666", size: 17 }),
        ],
        alignment: AlignmentType.CENTER,
        border: {
          top: { style: BorderStyle.SINGLE, size: 4, color: "FCA5A5", space: 4 },
        },
      }),
    ],
  });
}

function createDraftCoverCallout(): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    rows: [
      new TableRow({
        children: [
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: "auto", fill: "FEE2E2" },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 12, color: "DC2626" },
              bottom: { style: BorderStyle.SINGLE, size: 12, color: "DC2626" },
              left: { style: BorderStyle.SINGLE, size: 18, color: "DC2626" },
              right: { style: BorderStyle.SINGLE, size: 12, color: "DC2626" },
            },
            margins: { top: 140, bottom: 140, left: 200, right: 200 },
            children: [
              new Paragraph({
                children: [new TextRun({ text: INTERNAL_DRAFT_WATERMARK, bold: true, color: "991B1B", size: 24 })],
                alignment: AlignmentType.CENTER,
                spacing: { after: 80 },
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text: "Generated for internal review and offline markup only. Do not distribute to the client until Manager Review approval and final export.",
                    color: "7F1D1D",
                    size: 19,
                  }),
                ],
                alignment: AlignmentType.CENTER,
                spacing: { after: 0 },
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function createInternalReviewSummaryTable(
  qualityReport: ProposalQualityReport | null,
  editorialReview: EditorialReviewReport | null,
  managerApproved: boolean,
): Table {
  const blockingQualityCount = (qualityReport?.findings ?? []).filter((f) => f.severity === "blocking").length;
  const blockingEditorialCount = (editorialReview?.findings ?? []).filter((f) => f.severity === "blocking").length;
  const unresolvedRequirementsCount = (qualityReport?.coverage ?? []).filter((c) => c.resolution === "unresolved").length;
  const semanticStatus = qualityReport?.semanticReviewStatus?.status ?? "not run";

  return createDataTable(
    ["Internal Review Status", "Current Checkpoint Value"],
    [
      ["Manager approval", managerApproved ? "Approved (internal draft export requested)" : "Pending Manager Review approval"],
      ["Blocking quality findings", String(blockingQualityCount)],
      ["Blocking writing findings", String(blockingEditorialCount)],
      ["Unresolved requirements", String(unresolvedRequirementsCount)],
      ["Semantic claim review", semanticStatus],
    ],
  );
}

export async function buildProposalDocxBuffer(input: BuildProposalDocxInput): Promise<ArrayBuffer> {
  const {
    proposalId,
    proposal,
    mode,
    proposalTitle,
    clientName,
    supplierName = "",
    version,
    generatedDate,
    managerApproved,
    qualityReport,
    editorialReview,
  } = input;

  const isDraft = mode === "draft";
  const docSections: (Paragraph | Table)[] = [];
  const proposalEntries = typeof proposal === "object"
    ? Object.entries(proposal).filter(([, section]) => (section as ProposalSection)?.blocks?.length || getSectionContent(section).trim())
    : [];
  const contentsEntries = proposalEntries.map(([key, section]) =>
    (section as ProposalSection)?.title || key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()),
  );
  if (typeof proposal === "string") {
    contentsEntries.push(...parseMarkdown(proposal)
      .filter((block): block is Extract<MarkdownBlock, { type: "heading" }> => block.type === "heading" && block.level <= 3)
      .map((block) => block.text));
  }
  if (qualityReport?.coverage.length) contentsEntries.push("Requirement Coverage Matrix");
  if (typeof proposal === "object" && collectProposalEvidence(proposal).length > 0) contentsEntries.push("Evidence and Traceability Register");

  if (isDraft) {
    docSections.push(
      createDraftCoverCallout(),
      new Paragraph({ spacing: { after: 200 } }),
    );
  }

  // Cover page and document control.
  docSections.push(
    new Paragraph({
      text: proposalTitle,
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { before: isDraft ? 800 : 2200, after: 320 },
    }),
    new Paragraph({
      children: [new TextRun({ text: `Prepared for ${clientName}`, size: 32, color: "2F75B5" })],
      alignment: AlignmentType.CENTER,
      spacing: { after: isDraft ? 400 : 800 },
    }),
    ...(supplierName ? [new Paragraph({ children: [new TextRun({ text: `Prepared by ${supplierName}`, size: 24, color: "666666" })], alignment: AlignmentType.CENTER, spacing: { after: isDraft ? 300 : 500 } })] : []),
    createDataTable(["Document Control", "Value"], [
      ["Proposal reference", proposalId],
      ["Version", version],
      ["Date", generatedDate],
      ["Status", isDraft ? INTERNAL_DRAFT_WATERMARK : "For client review"],
      ["Confidentiality", isDraft ? "Internal review only — do not distribute externally" : "Confidential - supplied solely for proposal evaluation"],
    ]),
    ...(isDraft
      ? [
          new Paragraph({ spacing: { before: 240, after: 120 } }),
          createInternalReviewSummaryTable(qualityReport, editorialReview, managerApproved),
        ]
      : []),
    new Paragraph({
      children: [new PageBreak()],
    }),
    new Paragraph({ text: "Contents", heading: HeadingLevel.HEADING_1, spacing: { after: 220 }, keepNext: true }),
    ...createStaticContents(contentsEntries),
    new Paragraph({ children: [new PageBreak()] }),
  );

  if (typeof proposal === "string") {
    docSections.push(...renderMarkdown(proposal));
  } else if (typeof proposal === "object") {
    for (const [key, section] of proposalEntries) {
      const title =
        (section as ProposalSection)?.title ||
        key
          .replace(/([A-Z])/g, " $1")
          .replace(/^./, (c) => c.toUpperCase());

      const content = getSectionContent(section);

      docSections.push(
        new Paragraph({
          text: title,
          heading: HeadingLevel.HEADING_1,
          keepNext: true,
          spacing: {
            before: 300,
            after: 150,
          },
        }),
      );

      if (Array.isArray((section as ProposalSection)?.blocks)) {
        docSections.push(...renderStructuredSection(section as StructuredProposalSection));
      } else if (content.trim()) {
        docSections.push(...renderMarkdown(content));
      }
    }

    const evidence = collectProposalEvidence(proposal);
    if (qualityReport?.coverage.length) {
      docSections.push(
        new Paragraph({ text: "Requirement Coverage Matrix", heading: HeadingLevel.HEADING_1, pageBreakBefore: true, keepNext: true }),
        new Paragraph({ children: [new TextRun("Every normalized requirement is shown as addressed, excluded, or unresolved. Mandatory unresolved entries block final export.")], spacing: { after: 160 } }),
        createDataTable(
          ["Requirement", "Class", "Resolution", "Proposal sections", "Evidence support", "Evidence"],
          qualityReport.coverage.map((item) => [item.requirementId, item.classification, item.resolution, item.proposalSectionKeys.join(", ") || "-", item.evidenceStatus === "supplier_evidence" ? "Supplier evidence" : item.evidenceStatus === "client_requirement_only" ? "Client requirement only" : "None", item.evidenceIds.join(", ") || "-"]),
        ),
      );
    }
    if (evidence.length > 0) {
      docSections.push(
        new Paragraph({ text: "Evidence and Traceability Register", heading: HeadingLevel.HEADING_1, pageBreakBefore: true, keepNext: true }),
        new Paragraph({
          children: [new TextRun("Evidence identifiers used in the proposal are consolidated here to keep the client-facing narrative concise.")],
          spacing: { after: 160 },
        }),
        createDataTable(
          ["ID", "Version", "Source", "Exact location", "Requirement IDs"],
          evidence.map((item) => [
            item.sourceId,
            String(item.version ?? 1),
            item.fileName.replace(/_/g, " "),
            [item.worksheetName, item.cellRange, typeof item.rowIndex === "number" ? `row ${item.rowIndex}` : null, item.pageNumber ? `page ${item.pageNumber}` : null, item.paragraphIndex !== null && item.paragraphIndex !== undefined ? `paragraph ${item.paragraphIndex}` : null, item.sectionTitle].filter(Boolean).join(" | ") || "Document-level source",
            item.requirementIds.join(", ") || "Not linked",
          ]),
        ),
      );
    }
  }

  const doc = new Document({
    numbering: {
      config: [
        {
          reference: "proposal-numbering",
          levels: [
            { level: 0, format: "decimal", text: "%1.", alignment: AlignmentType.LEFT },
            { level: 1, format: "decimal", text: "%1.%2.", alignment: AlignmentType.LEFT },
            { level: 2, format: "decimal", text: "%1.%2.%3.", alignment: AlignmentType.LEFT },
          ],
        },
      ],
    },
    styles: {
      default: {
        document: { run: { font: "Aptos", size: 21, color: "222222" }, paragraph: { spacing: { line: 276, after: 120 } } },
        heading1: { run: { font: "Aptos Display", size: 32, bold: true, color: "1F4E79" }, paragraph: { spacing: { before: 240, after: 140 } } },
        heading2: { run: { font: "Aptos Display", size: 25, bold: true, color: "2F75B5" }, paragraph: { spacing: { before: 200, after: 100 } } },
        title: { run: { font: "Aptos Display", size: 52, bold: true, color: "1F4E79" } },
      },
    },
    sections: [
      {
        properties: {
          titlePage: true,
          page: { margin: { top: 1080, right: 1080, bottom: 1080, left: 1080, header: 540, footer: 540 } },
        },
        headers: isDraft
          ? {
              first: createDraftHeaderBanner(proposalTitle),
              default: createDraftHeaderBanner(proposalTitle),
            }
          : {
              first: new Header({ children: [] }),
              default: new Header({
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: proposalTitle, color: "666666", size: 17 })],
                    alignment: AlignmentType.RIGHT,
                    border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: "B4C6E7", space: 4 } },
                  }),
                ],
              }),
            },
        footers: isDraft
          ? {
              first: createDraftFooter(),
              default: createDraftFooter(),
            }
          : {
              first: new Footer({ children: [] }),
              default: new Footer({
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({ text: "Confidential  |  ", color: "666666", size: 17 }),
                      new TextRun({ children: ["Page ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES], color: "666666", size: 17 }),
                    ],
                    alignment: AlignmentType.CENTER,
                  }),
                ],
              }),
            },
        children: docSections,
      },
    ],
  });

  return Packer.toArrayBuffer(doc);
}

export async function GET(
  req: NextRequest,
  {
    params,
  }: {
    params: Promise<{ id: string }>;
  }
) {
  try {
    const { id: proposalId } = await params;
    const { requireProposalAccess } = await import("@/lib/auth/session");
    await requireProposalAccess(proposalId, "view");

    const mode = resolveExportMode(req.nextUrl.searchParams.get("mode"));
    if (!mode) {
      return NextResponse.json(
        { error: "Invalid export mode. Use 'draft' or 'final'." },
        { status: 400 },
      );
    }

    const config = {
      configurable: {
        thread_id: proposalId,
      },
    };

    const { getCompiledGraph } = await import("@/lib/workflow/graph");
    const graph = await getCompiledGraph();
    const state = await graph.getState(config);

    const storedProposal =
      state.values?.finalProposal ||
      state.values?.proposalDraft;

    if (!storedProposal) {
      return NextResponse.json(
        { error: "Proposal data not found for given thread ID" },
        { status: 404 },
      );
    }

    const stateValues = state.values as Record<string, unknown>;
    const proposal: string | ProposalDraft = typeof storedProposal === "object" && !Array.isArray(storedProposal)
      ? finalizeProposalDraft(storedProposal as ProposalDraft, (stateValues.qualityFindingResolutions as Parameters<typeof finalizeProposalDraft>[1]) ?? {})
      : String(storedProposal);
    let qualityReport: ProposalQualityReport | null = null;
    let editorialReview: EditorialReviewReport | null = null;
    if (typeof proposal === "object") {
      qualityReport = evaluateProposalQuality({
        semanticReview: (stateValues.qualityReport as ProposalQualityReport | undefined)?.claimReview,
        requirements: (stateValues.normalizedRequirements as NormalizedRequirement[] | undefined) ?? [],
        proposal,
        evidence: collectProposalEvidence(proposal),
        requirementSectionOverrides: (stateValues.requirementSectionOverrides as Parameters<typeof evaluateProposalQuality>[0]["requirementSectionOverrides"]) ?? {},
        qualityFindingResolutions: (stateValues.qualityFindingResolutions as Parameters<typeof evaluateProposalQuality>[0]["qualityFindingResolutions"]) ?? {},
      });
      editorialReview = evaluateEditorialQuality(proposal);
      if (mode === "final" && (stateValues.managerApproved !== true || qualityReport.blocking || editorialReview.blocking)) {
        return NextResponse.json({
          error: stateValues.managerApproved !== true
            ? "Final export blocked until Manager Review approval."
            : editorialReview.blocking
              ? "Final export blocked by unresolved editorial findings."
              : "Final export blocked by unresolved quality findings.",
          qualityReport,
          editorialReview,
        }, { status: 422 });
      }
    }

    const metadata = stateValues.proposalMetadata && typeof stateValues.proposalMetadata === "object" ? stateValues.proposalMetadata as Record<string, unknown> : {};
    const proposalTitle = String(metadata.proposalTitle || state.values?.title || "Business Proposal");
    const clientName = String(metadata.clientName || stateValues.clientName || stateValues.customerName || "Client");
    const supplierName = String(metadata.supplierName || "");
    const version = String(metadata.proposalVersion || stateValues.proposalVersion || "1.0");
    const generatedDate = new Intl.DateTimeFormat("en-GB", {
      day: "2-digit", month: "long", year: "numeric",
    }).format(new Date());

    const arrayBuffer = await buildProposalDocxBuffer({
      proposalId,
      proposal,
      mode,
      proposalTitle,
      clientName,
      supplierName,
      version,
      generatedDate,
      managerApproved: stateValues.managerApproved === true,
      qualityReport,
      editorialReview,
    });

    const filename = buildExportFilename(proposalId, mode);

    return new NextResponse(arrayBuffer, {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Export-Mode": mode === "final" ? "final" : "internal-draft",
        "Cache-Control": "no-store",
      },
    });
  } catch (error: unknown) {
    const { authErrorResponse } = await import("@/lib/auth/session");
    const auth = authErrorResponse(error); if (auth) return auth;
    console.error("Export Route Error:", error);

    return NextResponse.json(
      { error: "Internal Server Error during export generation" },
      { status: 500 },
    );
  }
}
