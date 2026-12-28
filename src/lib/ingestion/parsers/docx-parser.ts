import JSZip from "jszip";
import { XMLParser } from "fast-xml-parser";
import { randomUUID } from "crypto";

import type {
  DocumentFigure,
  DocumentSection,
  DocumentTable,
  TextBlock,
} from "../types/document-model";

export interface ParsedDocxContent {
  sections: DocumentSection[];
  textBlocks: TextBlock[];
  tables: DocumentTable[];
  figures: DocumentFigure[];
  rawText: string;
}

interface StyleInfo {
  id: string;
  name?: string;
  basedOn?: string;
  outlineLevel?: number;
}

interface ParagraphInfo {
  text: string;
  styleId?: string;
  styleName?: string;
  outlineLevel?: number;
  pageBreakBefore: boolean;
  renderedPageBreak: boolean;
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  preserveOrder: false,
  trimValues: true,
});

/**
 * Main DOCX parser.
 */
export async function parseDocx(
  buffer: Buffer
): Promise<ParsedDocxContent> {
  const zip = await JSZip.loadAsync(buffer);

  const documentXml = await readZipFile(
    zip,
    "word/document.xml"
  );

  const stylesXml = await readZipFile(
    zip,
    "word/styles.xml"
  );

  const relationshipsXml = await readZipFile(
    zip,
    "word/_rels/document.xml.rels"
  );

  if (!documentXml) {
    throw new Error(
      "Invalid DOCX: word/document.xml not found"
    );
  }

  const styles = parseStyles(stylesXml);

  const relationships =
    parseRelationships(relationshipsXml);

  const documentObject =
    xmlParser.parse(documentXml);

  const body =
    documentObject?.document?.body;

  if (!body) {
    throw new Error(
      "Invalid DOCX: document.body not found"
    );
  }

  const sections: DocumentSection[] = [];
  const textBlocks: TextBlock[] = [];
  const tables: DocumentTable[] = [];
  const figures: DocumentFigure[] = [];

  let order = 0;
  let pageNumber = 1;

  let currentSectionId:
    | string
    | null = null;

  const bodyChildren =
    toArray(body.p);

  const tableChildren =
    toArray(body.tbl);

  /*
   * We must preserve document order.
   *
   * fast-xml-parser's normal object representation
   * does not preserve mixed p/tbl ordering reliably.
   *
   * Therefore parse body XML separately for ordered
   * top-level paragraphs/tables.
   */
  const orderedElements =
    extractBodyElements(documentXml);

  for (
    const element of orderedElements
  ) {
    if (element.type === "paragraph") {
      const paragraph =
        parseParagraphXml(
          element.xml,
          styles
        );

      if (!paragraph) {
        continue;
      }

      /*
       * Explicit page break.
       */
      if (
        paragraph.pageBreakBefore &&
        textBlocks.length > 0
      ) {
        pageNumber++;
      }

      /*
       * Word's lastRenderedPageBreak.
       */
      if (
        paragraph.renderedPageBreak &&
        textBlocks.length > 0
      ) {
        pageNumber++;
      }

      /*
       * Heading detection.
       */
      const headingLevel =
        detectHeadingLevel(
          paragraph,
          styles
        );

      if (
        headingLevel !== null &&
        paragraph.text.length > 0
      ) {
        const sectionId =
          randomUUID();

        const parent =
          findParentSection(
            sections,
            headingLevel
          );

        const section: DocumentSection = {
          id: sectionId,
          title: paragraph.text,
          level: headingLevel,
          order: order++,
          parentSectionId:
            parent?.id,
          textBlockIds: [],
        };

        sections.push(section);

        currentSectionId =
          sectionId;

        const block =
          createTextBlock(
            paragraph.text,
            "heading",
            order++,
            currentSectionId,
            pageNumber,
            paragraph
          );

        textBlocks.push(block);

        section.textBlockIds.push(
          block.id
        );

        continue;
      }

      /*
       * Normal paragraph.
       */
      if (
        paragraph.text.length > 0
      ) {
        const block =
          createTextBlock(
            paragraph.text,
            "paragraph",
            order++,
            currentSectionId,
            pageNumber,
            paragraph
          );

        textBlocks.push(block);

        const section =
          sections.find(
            (s) =>
              s.id ===
              currentSectionId
          );

        if (section) {
          section.textBlockIds.push(
            block.id
          );
        }
      }

      /*
       * Images inside paragraph.
       */
      const imageRids =
        extractImageRelationshipIds(
          element.xml
        );

      for (
        const rid of imageRids
      ) {
        figures.push({
          id: randomUUID(),
          type: "image",
          order: order++,
          sectionId:
             currentSectionId ?? undefined,
          pageNumber,
          fileName:
            relationships[rid] ??
            rid,
          metadata: {
            relationshipId: rid,
          },
        });
      }
    }

    if (element.type === "table") {
      const table =
        parseTableXml(
          element.xml,
          currentSectionId,
          order++
        );

      if (table) {
        tables.push(table);
      }
    }
  }

  const rawText = [
    ...textBlocks
      .sort(
        (a, b) =>
          a.order - b.order
      )
      .map(
        (block) =>
          block.text
      ),

    ...tables.map(
      tableToText
    ),
  ]
    .join("\n\n")
    .trim();

  return {
    sections,
    textBlocks,
    tables,
    figures,
    rawText,
  };
}

/* =========================================================
 * DOCX BODY ORDER
 * ========================================================= */

function extractBodyElements(
  xml: string
): Array<{
  type: "paragraph" | "table";
  xml: string;
}> {
  const bodyMatch =
    xml.match(
      /<w:body[\s\S]*?<\/w:body>/i
    );

  if (!bodyMatch) {
    return [];
  }

  const bodyXml =
    bodyMatch[0];

  const result: Array<{
    type: "paragraph" | "table";
    xml: string;
  }> = [];

  const regex =
    /<w:(p|tbl)\b[\s\S]*?<\/w:\1>/gi;

  let match: RegExpExecArray | null;

  while (
    (match =
      regex.exec(bodyXml)) !==
    null
  ) {
    result.push({
      type:
        match[1].toLowerCase() ===
        "p"
          ? "paragraph"
          : "table",
      xml: match[0],
    });
  }

  return result;
}

/* =========================================================
 * STYLES
 * ========================================================= */

function parseStyles(
  xml: string
): Map<string, StyleInfo> {
  const result =
    new Map<string, StyleInfo>();

  if (!xml) {
    return result;
  }

  const parsed =
    xmlParser.parse(xml);

  const styles =
    toArray(
      parsed?.styles?.style
    );

  for (
    const style of styles
  ) {
    const id =
      style?.["@_w:styleId"] ??
      style?.["@_styleId"];

    if (!id) {
      continue;
    }

    const name =
      style?.name?.["@_w:val"] ??
      style?.name?.["@_val"];

    const basedOn =
      style?.basedOn?.["@_w:val"] ??
      style?.basedOn?.["@_val"];

    const outlineValue =
      style?.pPr?.outlineLvl?.[
        "@_w:val"
      ] ??
      style?.pPr?.outlineLvl?.[
        "@_val"
      ];

    const outlineLevel =
      outlineValue !== undefined
        ? Number(outlineValue)
        : undefined;

    result.set(id, {
      id,
      name,
      basedOn,
      outlineLevel:
        Number.isFinite(
          outlineLevel
        )
          ? outlineLevel
          : undefined,
    });
  }

  return result;
}

/* =========================================================
 * PARAGRAPH
 * ========================================================= */

function parseParagraphXml(
  xml: string,
  styles: Map<string, StyleInfo>
): ParagraphInfo | null {
  const parsed =
    xmlParser.parse(xml);

  const p =
    parsed?.p;

  if (!p) {
    return null;
  }

  const pPr =
    p.pPr ?? {};

  const styleId =
    pPr?.pStyle?.["@_w:val"] ??
    pPr?.pStyle?.["@_val"];

  const resolvedStyle =
    styleId
      ? resolveStyle(
          styleId,
          styles
        )
      : undefined;

  const outlineValue =
    pPr?.outlineLvl?.["@_w:val"] ??
    pPr?.outlineLvl?.["@_val"];

  const outlineLevel =
    outlineValue !== undefined
      ? Number(outlineValue)
      : undefined;

  const pageBreakBefore =
    pPr?.pageBreakBefore !==
    undefined;

  const renderedPageBreak =
    xml.includes(
      "<w:lastRenderedPageBreak"
    );

  const text =
    extractWordText(
      p
    );

  return {
    text:
      normalizeText(text),

    styleId,

    styleName:
      resolvedStyle?.name,

    outlineLevel:
      Number.isFinite(
        outlineLevel
      )
        ? outlineLevel
        : resolvedStyle?.outlineLevel,

    pageBreakBefore,

    renderedPageBreak,
  };
}

/* =========================================================
 * HEADING DETECTION
 * ========================================================= */

function detectHeadingLevel(
  paragraph: ParagraphInfo,
  styles: Map<string, StyleInfo>
): number | null {
  /*
   * 1. Explicit outline level.
   */
  if (
    paragraph.outlineLevel !==
    undefined
  ) {
    return clampHeadingLevel(
      paragraph.outlineLevel + 1
    );
  }

  /*
   * 2. Heading style.
   */
  const styleName =
    paragraph.styleName
      ?.trim();

  if (styleName) {
    const headingMatch =
      styleName.match(
        /^heading\s*([1-6])$/i
      );

    if (headingMatch) {
      return Number(
        headingMatch[1]
      );
    }

    /*
     * Custom heading styles.
     */
    const customHeading =
      styleName.match(
        /(?:heading|section|chapter|subsection|level)[\s_-]*(\d+)/i
      );

    if (customHeading) {
      return clampHeadingLevel(
        Number(
          customHeading[1]
        )
      );
    }

    if (
      /^title$/i.test(
        styleName
      )
    ) {
      return 1;
    }

    if (
      /^chapter$/i.test(
        styleName
      )
    ) {
      return 1;
    }

    if (
      /^section$/i.test(
        styleName
      )
    ) {
      return 2;
    }

    if (
      /^subsection$/i.test(
        styleName
      )
    ) {
      return 3;
    }
  }

  /*
   * 3. Numbered-heading fallback.
   *
   * Example:
   *
   * 1 Introduction       -> H1
   * 1.1 Scope            -> H2
   * 1.1.1 Architecture   -> H3
   */
  return detectNumberedHeading(
    paragraph.text
  );
}

function detectNumberedHeading(
  text: string
): number | null {
  if (!text) {
    return null;
  }

  if (
    text.length > 180
  ) {
    return null;
  }

  if (
    /[.!?]$/.test(text)
  ) {
    return null;
  }

  const match =
    text.match(
      /^(\d+(?:\.\d+){0,5})[\s.)-]+/
    );

  if (!match) {
    return null;
  }

  const level =
    match[1].split(
      "."
    ).length;

  return clampHeadingLevel(
    level
  );
}

function clampHeadingLevel(
  level: number
): number {
  return Math.min(
    6,
    Math.max(
      1,
      level
    )
  );
}

/* =========================================================
 * TEXT BLOCK
 * ========================================================= */

function createTextBlock(
  text: string,
  type: "paragraph" | "heading",
  order: number,
  sectionId:
    | string
    | null,
  pageNumber: number,
  paragraph: ParagraphInfo
): TextBlock {
  return {
    id: randomUUID(),

    type,

    text,

    order,

    sectionId:
      sectionId ?? undefined,

    pageNumber,

    metadata: {
      styleId:
        paragraph.styleId,

      styleName:
        paragraph.styleName,
    },
  };
}

/* =========================================================
 * TABLE
 * ========================================================= */

function parseTableXml(
  xml: string,
  sectionId:
    | string
    | null,
  order: number
): DocumentTable | null {
  const parsed =
    xmlParser.parse(xml);

  const tbl =
    parsed?.tbl;

  if (!tbl) {
    return null;
  }

  const rows =
    toArray(
      tbl?.tr
    );

  const values: string[][] =
    [];

  for (
    const row of rows
  ) {
    const cells =
      toArray(
        row?.tc
      );

    const cellValues =
      cells.map(
        (cell: any) =>
          normalizeText(
            extractWordText(
              cell
            )
          )
      );

    if (
      cellValues.length
    ) {
      values.push(
        cellValues
      );
    }
  }

  if (!values.length) {
    return null;
  }

  return {
    id: randomUUID(),

    order,

    sectionId:
      sectionId ?? undefined,

    headers:
      values[0] ?? [],

    rows:
      values.slice(1),

    metadata: {
      source: "docx",
    },
  };
}

/* =========================================================
 * IMAGES
 * ========================================================= */

function extractImageRelationshipIds(
  xml: string
): string[] {
  const result: string[] =
    [];

  const regex =
    /r:embed=["']([^"']+)["']/gi;

  let match: RegExpExecArray | null;

  while (
    (match =
      regex.exec(xml)) !==
    null
  ) {
    result.push(
      match[1]
    );
  }

  return [
    ...new Set(
      result
    ),
  ];
}

function parseRelationships(
  xml: string
): Record<
  string,
  string
> {
  const result:
    Record<
      string,
      string
    > = {};

  if (!xml) {
    return result;
  }

  const parsed =
    xmlParser.parse(xml);

  const relationships =
    toArray(
      parsed?.Relationships
        ?.Relationship
    );

  for (
    const relationship of relationships
  ) {
    const id =
      relationship?.["@_Id"];

    const target =
      relationship?.["@_Target"];

    if (
      id &&
      target
    ) {
      result[id] =
        target;
    }
  }

  return result;
}

/* =========================================================
 * WORD TEXT
 * ========================================================= */

function extractWordText(
  node: any
): string {
  const parts: string[] =
    [];

  walkWordNode(
    node,
    parts
  );

  return parts.join("");
}

function walkWordNode(
  node: any,
  parts: string[]
): void {
  if (
    node === null ||
    node === undefined
  ) {
    return;
  }

  if (
    typeof node ===
    "string"
  ) {
    parts.push(node);
    return;
  }

  if (
    typeof node !==
    "object"
  ) {
    return;
  }

  /*
   * Word text.
   */
  if (
    node.t !== undefined
  ) {
    for (
      const value of
      toArray(node.t)
    ) {
      if (
        typeof value ===
        "string"
      ) {
        parts.push(value);
      } else if (
        value?.["#text"] !==
        undefined
      ) {
        parts.push(
          String(
            value[
              "#text"
            ]
          )
        );
      }
    }
  }

  /*
   * Deleted text.
   */
  if (
    node.delText !==
    undefined
  ) {
    for (
      const value of
      toArray(
        node.delText
      )
    ) {
      if (
        typeof value ===
        "string"
      ) {
        parts.push(value);
      }
    }
  }

  /*
   * Tabs.
   */
  if (
    node.tab !==
    undefined
  ) {
    parts.push(" ");
  }

  /*
   * Breaks.
   */
  if (
    node.br !==
    undefined ||
    node.cr !==
    undefined
  ) {
    parts.push("\n");
  }

  /*
   * Recursively walk children.
   */
  for (
    const [key, value] of
    Object.entries(node)
  ) {
    if (
      key === "t" ||
      key === "delText" ||
      key === "tab" ||
      key === "br" ||
      key === "cr" ||
      key === "pPr"
    ) {
      continue;
    }

    for (
      const item of
      toArray(value)
    ) {
      if (
        typeof item ===
        "object"
      ) {
        walkWordNode(
          item,
          parts
        );
      }
    }
  }
}

/* =========================================================
 * STYLE INHERITANCE
 * ========================================================= */

function resolveStyle(
  styleId: string,
  styles: Map<string, StyleInfo>
): StyleInfo | undefined {
  const original =
    styles.get(styleId);

  if (!original) {
    return undefined;
  }

  const result: StyleInfo = {
    ...original,
  };

  const visited =
    new Set<string>();

  let current =
    original;

  while (
    current.basedOn &&
    !visited.has(
      current.basedOn
    )
  ) {
    visited.add(
      current.basedOn
    );

    const parent =
      styles.get(
        current.basedOn
      );

    if (!parent) {
      break;
    }

    if (
      !result.name &&
      parent.name
    ) {
      result.name =
        parent.name;
    }

    if (
      result.outlineLevel ===
      undefined &&
      parent.outlineLevel !==
        undefined
    ) {
      result.outlineLevel =
        parent.outlineLevel;
    }

    current =
      parent;
  }

  return result;
}

/* =========================================================
 * SECTION HIERARCHY
 * ========================================================= */

function findParentSection(
  sections: DocumentSection[],
  level: number
): DocumentSection | undefined {
  for (
    let i =
      sections.length - 1;
    i >= 0;
    i--
  ) {
    if (
      sections[i].level <
      level
    ) {
      return sections[i];
    }
  }

  return undefined;
}

/* =========================================================
 * HELPERS
 * ========================================================= */

function toArray<T>(
  value: T | T[] | undefined
): T[] {
  if (
    value === undefined ||
    value === null
  ) {
    return [];
  }

  return Array.isArray(
    value
  )
    ? value
    : [value];
}

function normalizeText(
  value: string
): string {
  return value
    .replace(
      /\u00a0/g,
      " "
    )
    .replace(
      /[ \t]+/g,
      " "
    )
    .replace(
      /\n{3,}/g,
      "\n\n"
    )
    .trim();
}

function tableToText(
  table: DocumentTable
): string {
  const lines: string[] =
    [];

  if (
    table.headers?.length
  ) {
    lines.push(
      table.headers.join(
        " | "
      )
    );
  }

  for (
    const row of
    table.rows ?? []
  ) {
    lines.push(
      row.join(
        " | "
      )
    );
  }

  return lines.join("\n");
}

async function readZipFile(
  zip: JSZip,
  path: string
): Promise<string> {
  const file =
    zip.file(path);

if (!file) {
    return "";
  }

  return file.async("text");
}