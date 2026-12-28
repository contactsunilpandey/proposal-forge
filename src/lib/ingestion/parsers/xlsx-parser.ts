// src/lib/ingestion/parsers/xlsx-parser.ts

import * as XLSX from "xlsx";

import type {
  DocumentTable,
  SpreadsheetSheet,
} from "../types/document-model";

export interface ParsedXlsxContent {
  sheets: SpreadsheetSheet[];
  tables: DocumentTable[];
  rawText: string;
}

interface DetectedTableRegion {
  range: string;
  title?: string;
  headers: string[];
  rows: string[][];
  startRow: number;
  startColumn: number;
  endRow: number;
  endColumn: number;
}

interface CellPosition {
  row: number;
  column: number;
}

export function parseXlsx(
  buffer: Buffer
): ParsedXlsxContent {
  const workbook = XLSX.read(buffer, {
    type: "buffer",
    cellDates: true,
    cellFormula: true,
  });

  const sheets: SpreadsheetSheet[] = [];
  const tables: DocumentTable[] = [];
  const textParts: string[] = [];

  workbook.SheetNames.forEach((sheetName, sheetIndex) => {
    const worksheet = workbook.Sheets[sheetName];

    if (!worksheet) {
      return;
    }

    const uncalculatedFormulaCells =
      findUncalculatedFormulaCells(worksheet);

    if (uncalculatedFormulaCells.length > 0) {
      throw new Error(
        `Worksheet "${sheetName}" contains formula cells without ` +
          `saved calculated values: ` +
          `${uncalculatedFormulaCells.slice(0, 20).join(", ")}. ` +
          `Open the workbook in Excel, recalculate it, save it, ` +
          `and upload it again.`
      );
    }

    const worksheetRange = worksheet["!ref"];

    if (!worksheetRange) {
      return;
    }

    const decodedRange = XLSX.utils.decode_range(worksheetRange);
    const normalizedRows = readNormalizedRows(
      worksheet,
      decodedRange
    );

    if (!hasAnyValue(normalizedRows)) {
      return;
    }

    const detectedRegions = detectTableRegions(
      normalizedRows,
      decodedRange.s.r,
      decodedRange.s.c
    );

    // Preserve the complete worksheet representation for workbook-level
    // inspection. Individual table boundaries are stored in `tables`.
    sheets.push({
      name: sheetName,
      order: sheetIndex,
      headers: normalizedRows[0] ?? [],
      rows: normalizedRows.slice(1),
      range: worksheetRange,
      metadata: {
        source: "xlsx",
        detectedTableCount: detectedRegions.length,
      },
    });

    textParts.push(`--- Sheet: ${sheetName} ---`);

    detectedRegions.forEach((region, tableIndexOnSheet) => {
      const title =
        region.title ??
        (detectedRegions.length === 1
          ? sheetName
          : `${sheetName} Table ${tableIndexOnSheet + 1}`);

      const table: DocumentTable = {
        id: `xlsx-table-${sheetIndex}-${region.range.replace(/[^A-Za-z0-9]+/g, "-")}`,
        title,
        order: tables.length,
        headers: region.headers,
        rows: region.rows,
        range: region.range,
        sheetName,
        sheetOrder: sheetIndex,
        metadata: {
          source: "xlsx",
          sheetName,
          sheetOrder: sheetIndex,
          tableOrder: tableIndexOnSheet,
          range: region.range,
          startRow: region.startRow,
          startColumn: region.startColumn,
          endRow: region.endRow,
          endColumn: region.endColumn,
        },
      };

      tables.push(table);

      textParts.push(`Table: ${title}`);
      textParts.push(`Range: ${region.range}`);

      if (region.headers.length > 0) {
        textParts.push(region.headers.join(" | "));
      }

      for (const row of region.rows) {
        textParts.push(row.join(" | "));
      }

      textParts.push("");
    });
  });

  return {
    sheets,
    tables,
    rawText: textParts.join("\n").trim(),
  };
}

function readNormalizedRows(
  worksheet: XLSX.WorkSheet,
  range: XLSX.Range
): string[][] {
  const rows: string[][] = [];

  for (let row = range.s.r; row <= range.e.r; row += 1) {
    const values: string[] = [];

    for (
      let column = range.s.c;
      column <= range.e.c;
      column += 1
    ) {
      const address = XLSX.utils.encode_cell({ r: row, c: column });
      const cell = worksheet[address];
      const formattedValue = cell
        ? XLSX.utils.format_cell(cell)
        : "";

      values.push(String(formattedValue ?? "").trim());
    }

    rows.push(values);
  }

  return rows;
}

/**
 * Detects independent populated regions using orthogonal cell adjacency.
 * This supports one table per sheet and multiple tables separated by one or
 * more completely blank rows or columns. A populated note touching a table is
 * treated as part of that table because no reliable boundary exists without a
 * blank separator or an explicit workbook table definition.
 */
function detectTableRegions(
  matrix: string[][],
  worksheetStartRow: number,
  worksheetStartColumn: number
): DetectedTableRegion[] {
  const rowCount = matrix.length;
  const columnCount = Math.max(
    0,
    ...matrix.map((row) => row.length)
  );
  const visited = Array.from(
    { length: rowCount },
    () => Array<boolean>(columnCount).fill(false)
  );
  const regions: DetectedTableRegion[] = [];
  const directions = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ] as const;

  for (let row = 0; row < rowCount; row += 1) {
    for (let column = 0; column < columnCount; column += 1) {
      if (
        visited[row][column] ||
        !isPopulated(matrix[row]?.[column])
      ) {
        continue;
      }

      const queue: CellPosition[] = [{ row, column }];
      visited[row][column] = true;

      let cursor = 0;
      let minRow = row;
      let maxRow = row;
      let minColumn = column;
      let maxColumn = column;

      while (cursor < queue.length) {
        const current = queue[cursor];
        cursor += 1;

        minRow = Math.min(minRow, current.row);
        maxRow = Math.max(maxRow, current.row);
        minColumn = Math.min(minColumn, current.column);
        maxColumn = Math.max(maxColumn, current.column);

        for (const [rowOffset, columnOffset] of directions) {
          const nextRow = current.row + rowOffset;
          const nextColumn = current.column + columnOffset;

          if (
            nextRow < 0 ||
            nextRow >= rowCount ||
            nextColumn < 0 ||
            nextColumn >= columnCount ||
            visited[nextRow][nextColumn] ||
            !isPopulated(matrix[nextRow]?.[nextColumn])
          ) {
            continue;
          }

          visited[nextRow][nextColumn] = true;
          queue.push({ row: nextRow, column: nextColumn });
        }
      }

      const region = buildTableRegion(
        matrix,
        minRow,
        maxRow,
        minColumn,
        maxColumn,
        worksheetStartRow,
        worksheetStartColumn
      );

      if (region) {
        regions.push(region);
      }
    }
  }

  return regions.sort(
    (left, right) =>
      left.startRow - right.startRow ||
      left.startColumn - right.startColumn
  );
}

function buildTableRegion(
  matrix: string[][],
  minRow: number,
  maxRow: number,
  minColumn: number,
  maxColumn: number,
  worksheetStartRow: number,
  worksheetStartColumn: number
): DetectedTableRegion | null {
  const regionRows = matrix
    .slice(minRow, maxRow + 1)
    .map((row) =>
      Array.from(
        { length: maxColumn - minColumn + 1 },
        (_, index) => row?.[minColumn + index] ?? ""
      )
    )
    .filter((row) => row.some(isPopulated));

  if (regionRows.length === 0) {
    return null;
  }

  // Treat a leading single-cell row as a title when a wider row follows it.
  const firstRowValueCount = countPopulated(regionRows[0]);
  const hasWiderFollowingRow = regionRows
    .slice(1)
    .some((row) => countPopulated(row) > firstRowValueCount);
  const hasTitleRow =
    firstRowValueCount === 1 && hasWiderFollowingRow;
  const title = hasTitleRow
    ? regionRows[0].find(isPopulated)
    : undefined;
  const tabularRows = hasTitleRow
    ? regionRows.slice(1)
    : regionRows;

  if (tabularRows.length === 0) {
    return null;
  }

  const headers = tabularRows[0];
  const rows = tabularRows.slice(1);
  const absoluteStartRow = worksheetStartRow + minRow;
  const absoluteStartColumn = worksheetStartColumn + minColumn;
  const absoluteEndRow = worksheetStartRow + maxRow;
  const absoluteEndColumn = worksheetStartColumn + maxColumn;

  return {
    title,
    headers,
    rows,
    range: XLSX.utils.encode_range({
      s: { r: absoluteStartRow, c: absoluteStartColumn },
      e: { r: absoluteEndRow, c: absoluteEndColumn },
    }),
    startRow: absoluteStartRow,
    startColumn: absoluteStartColumn,
    endRow: absoluteEndRow,
    endColumn: absoluteEndColumn,
  };
}

function hasAnyValue(rows: string[][]): boolean {
  return rows.some((row) => row.some(isPopulated));
}

function countPopulated(row: string[]): number {
  return row.filter(isPopulated).length;
}

function isPopulated(value: string | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function findUncalculatedFormulaCells(
  sheet: XLSX.WorkSheet
): string[] {
  const uncalculatedCells: string[] = [];

  for (const address of Object.keys(sheet)) {
    if (address.startsWith("!")) {
      continue;
    }

    const cell = sheet[address];

    if (
      cell?.f &&
      (cell.v === undefined ||
        cell.v === null ||
        cell.v === "")
    ) {
      uncalculatedCells.push(address);
    }
  }

  return uncalculatedCells;
}
