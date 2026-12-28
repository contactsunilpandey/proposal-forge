import { pool } from "@/lib/db";
import { reconcileCommercialTables } from "./commercial-reconciliation";

export interface CostingSourceTable {
  tableId: string;
  sheetName: string;
  sheetIndex: number;
  tableName: string | null;
  range: string | null;
  headers: string[];
  rows: string[][];
}

export interface RetrievedCosting {
  status: "available" | "not_found";
  commercialDocumentId?: string;
  sourceFileName?: string;
  tables: CostingSourceTable[];
  proposalMarkdown: string;
  integrityCorrections?: string[];
}

type CostingRow = {
  document_id: string;
  file_name: string;
  table_id: string;
  sheet_name: string;
  sheet_index: number;
  table_name: string | null;
  range: string | null;
  table_data: unknown;
};

function asStringMatrix(value: unknown): string[][] {
  return Array.isArray(value)
    ? value.map((row) =>
        Array.isArray(row) ? row.map((cell) => String(cell ?? "")) : []
      )
    : [];
}

function parseTableData(value: unknown): Pick<CostingSourceTable, "headers" | "rows"> {
  const data = value && typeof value === "object"
    ? (value as { headers?: unknown; rows?: unknown })
    : {};

  return {
    headers: Array.isArray(data.headers)
      ? data.headers.map((header) => String(header ?? ""))
      : [],
    rows: asStringMatrix(data.rows),
  };
}

function markdownCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
}

// function renderSourceTable(table: CostingSourceTable): string {
//   const rows = table.headers.length > 0 ? [table.headers, ...table.rows] : table.rows;
//   if (rows.length === 0) return "";

//   const width = Math.max(...rows.map((row) => row.length));
//   const normalize = (row: string[]) =>
//     Array.from({ length: width }, (_, index) => markdownCell(row[index] ?? ""));

//   const [firstRow, ...bodyRows] = rows.map(normalize);
//   const title = table.tableName || table.sheetName;
//   const location = table.range ? ` (${table.range})` : "";

//   return [
//     `### ${title}${location}`,
//     `Source: \`${table.sheetName}\``,
//     `| ${firstRow.join(" | ")} |`,
//     `| ${firstRow.map(() => "---").join(" | ")} |`,
//     ...bodyRows.map((row) => `| ${row.join(" | ")} |`),
//   ].join("\n");
// }

function formatSheetTitle(value: string): string {
  return value
    .replace(/^\d+_/, "")
    .replace(/_/g, " ");
}

function renderSourceTable(
  table: CostingSourceTable
): string {
  const rows =
    table.headers.length > 0
      ? [table.headers, ...table.rows]
      : table.rows;

  if (rows.length === 0) {
    return "";
  }

  const width = Math.max(
    ...rows.map((row) => row.length)
  );

  const normalize = (row: string[]) =>
    Array.from(
      { length: width },
      (_, index) =>
        markdownCell(row[index] ?? "")
    );

  const [firstRow, ...bodyRows] =
    rows.map(normalize);

  const rawTitle =
    table.tableName || table.sheetName;

  const title =
    formatSheetTitle(rawTitle);

  const location = table.range
    ? ` (${table.range})`
    : "";

  return [
    `### ${title}${location}`,
    `Source: \`${table.sheetName}\``,
    `| ${firstRow.join(" | ")} |`,
    `| ${firstRow.map(() => "---").join(" | ")} |`,
    ...bodyRows.map(
      (row) => `| ${row.join(" | ")} |`
    ),
  ].join("\n");
}

function renderCostingMarkdown(tables: CostingSourceTable[]): string {
  return [
    "## Commercial Pricing",
    "The following figures are reproduced directly from the approved commercial workbook. No prices, quantities, totals, taxes, discounts, assumptions, or terms have been generated or recalculated.",
    ...tables.map(renderSourceTable).filter(Boolean),
  ].join("\n\n");
}

export async function retrieveCommercialCosting(input: {
  proposalId: string;
  commercialDocumentId?: string;
  ownerId: string;
}): Promise<RetrievedCosting> {
  const result = await pool.query<CostingRow>(
    `
    SELECT
      d.id AS document_id,
      d.file_name,
      et.id AS table_id,
      es.sheet_name,
      es.sheet_index,
      et.table_name,
      et.range,
      et.table_data
    FROM documents d
    JOIN excel_workbooks ew ON ew.document_id = d.id
    JOIN excel_sheets es ON es.workbook_id = ew.id
    JOIN excel_tables et ON et.sheet_id = es.id
    WHERE d.document_type = 'commercial'
      AND d.owner_id = $3::uuid
      AND (
        ($2::uuid IS NOT NULL AND d.id = $2::uuid)
        OR ($2::uuid IS NULL AND d.metadata ->> 'proposalId' = $1)
      )
    ORDER BY es.sheet_index, et.created_at, et.id
    `,
    [input.proposalId, input.commercialDocumentId ?? null, input.ownerId]
  );

  if (result.rows.length === 0) {
    return {
      status: "not_found",
      tables: [],
      proposalMarkdown:
        "## Commercial Pricing\n\nPricing is pending because no commercial workbook is linked to this proposal.",
    };
  }

  const first = result.rows[0];
  const sourceTables = result.rows.map((row) => ({
    tableId: row.table_id,
    sheetName: row.sheet_name,
    sheetIndex: row.sheet_index,
    tableName: row.table_name,
    range: row.range,
    ...parseTableData(row.table_data),
  }));
  const reconciliation = reconcileCommercialTables(sourceTables);
  const tables = reconciliation.tables;

  return {
    status: "available",
    commercialDocumentId: first.document_id,
    sourceFileName: first.file_name,
    tables,
    proposalMarkdown: renderCostingMarkdown(tables),
    integrityCorrections: reconciliation.corrections,
  };
}
