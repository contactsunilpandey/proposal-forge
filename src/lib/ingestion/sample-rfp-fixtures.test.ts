import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { reconcileCommercialTables } from "@/lib/costing/commercial-reconciliation";
import type { CostingSourceTable } from "@/lib/costing/commercial-costing.repository";
import { createDocumentChunks } from "./chunking/document-chunker";
import { parseXlsx } from "./parsers/xlsx-parser";
import { DocumentIngestionService } from "./services/document-ingestion.service";
import { validateUploadedFile } from "./upload-validation";

const SAMPLE_ROOT = path.resolve(process.cwd(), "examples", "sample-rfps");
const MAX_FIXTURE_FILE_BYTES = 256 * 1024; // Keep community fixture packs lightweight & cost-effective

function discoverSamplePacks(): string[] {
  if (!fs.existsSync(SAMPLE_ROOT)) return [];
  return fs
    .readdirSync(SAMPLE_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

describe("anonymized sample RFP fixture packs", () => {
  const packs = discoverSamplePacks();
  const ingestionService = new DocumentIngestionService();

  it("includes the canonical acme-cloud-migration pack and catalog README", () => {
    expect(fs.existsSync(path.join(SAMPLE_ROOT, "README.md"))).toBe(true);
    expect(packs).toContain("acme-cloud-migration");
  });

  for (const packName of packs) {
    describe(`pack: ${packName}`, () => {
      const packDir = path.join(SAMPLE_ROOT, packName);
      const allFiles = fs
        .readdirSync(packDir, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name)
        .sort();
      const fixtureFiles = allFiles.filter(
        (fileName) => fileName.toLowerCase() !== "readme.md"
      );

      it("has a README and compact uploadable source + commercial files", () => {
        expect(allFiles.some((f) => f.toLowerCase() === "readme.md")).toBe(true);
        expect(fixtureFiles.some((f) => f.toLowerCase().endsWith(".xlsx"))).toBe(true);
        expect(fixtureFiles.some((f) => !f.toLowerCase().endsWith(".xlsx"))).toBe(true);

        for (const fileName of fixtureFiles) {
          const stats = fs.statSync(path.join(packDir, fileName));
          expect(stats.size).toBeGreaterThan(0);
          expect(stats.size).toBeLessThanOrEqual(MAX_FIXTURE_FILE_BYTES);
          expect(
            validateUploadedFile({ name: fileName, size: stats.size })
          ).toEqual({ ok: true });
        }
      });

      it("ingests every fixture file cleanly through DocumentIngestionService", async () => {
        for (const fileName of fixtureFiles) {
          const buffer = fs.readFileSync(path.join(packDir, fileName));
          const result = await ingestionService.ingest({
            buffer,
            filename: fileName,
            docType: fileName.toLowerCase().endsWith(".xlsx")
              ? "commercial"
              : "knowledge_base",
          });

          expect(result.success, `Failed to ingest ${packName}/${fileName}: ${result.error}`).toBe(true);
          expect(result.document).toBeDefined();
          expect(result.document!.textBlocks.length).toBeGreaterThan(0);

          const chunks = createDocumentChunks(result.document!, {
            maxCharacters: 1000,
            overlapCharacters: 200,
          });
          expect(chunks.length).toBeGreaterThan(0);
          expect(new Set(chunks.map((chunk) => chunk.id)).size).toBe(chunks.length);
        }
      });

      it("parses every commercial XLSX deterministically with zero errors", () => {
        const xlsxFiles = fixtureFiles.filter((f) =>
          f.toLowerCase().endsWith(".xlsx")
        );

        for (const fileName of xlsxFiles) {
          const buffer = fs.readFileSync(path.join(packDir, fileName));
          const parsed = parseXlsx(buffer);
          expect(parsed.sheets.length).toBeGreaterThan(0);
          expect(parsed.tables.length).toBeGreaterThan(0);

          const costingTables: CostingSourceTable[] = parsed.tables.map((table) => ({
            tableId: table.id,
            sheetName: table.sheetName ?? "",
            sheetIndex: table.sheetOrder ?? 0,
            tableName: table.title ?? null,
            range: table.range ?? null,
            headers: table.headers,
            rows: table.rows,
          }));
          const reconciled = reconcileCommercialTables(costingTables);
          expect(reconciled.tables.length).toBe(parsed.tables.length);
        }
      });
    });
  }

  it("extracts all 7 tables and exact deterministic totals from acme-cloud-migration XLSX", () => {
    const xlsxPath = path.join(
      SAMPLE_ROOT,
      "acme-cloud-migration",
      "sample-commercials-acme-cloud.xlsx"
    );
    const parsed = parseXlsx(fs.readFileSync(xlsxPath));

    expect(parsed.sheets.map((sheet) => sheet.name)).toEqual([
      "1_Rate_Card_and_Effort",
      "2_Workstreams_and_Summary",
      "3_Annual_Licensing_and_Support",
    ]);
    expect(parsed.tables.map((table) => table.title)).toEqual([
      "Location Rate Card (USD/Day)",
      "Implementation Effort",
      "Workstream Breakdown",
      "Commercial Assumptions",
      "Volume Discounts",
      "Commercial Summary",
      "Annual Licensing and Support Tiers (USD)",
    ]);

    const costingTables: CostingSourceTable[] = parsed.tables.map((table) => ({
      tableId: table.id,
      sheetName: table.sheetName ?? "",
      sheetIndex: table.sheetOrder ?? 0,
      tableName: table.title ?? null,
      range: table.range ?? null,
      headers: table.headers,
      rows: table.rows,
    }));

    const reconciled = reconcileCommercialTables(costingTables);
    expect(reconciled.corrections).toEqual([]);

    const summary = reconciled.tables.find(
      (table) => table.tableName === "Commercial Summary"
    );
    expect(summary?.rows).toEqual([
      ["Implementation gross", "140580"],
      ["Indicative price", "187440"],
      ["Discount applicability", "Applicable"],
      ["Discount rate", "0.05"],
      ["Discount amount", "9372"],
      ["Final offered price", "178068"],
    ]);
  });

  it("extracts clean Markdown section titles and stays compact for low-cost LLM testing", async () => {
    const packDir = path.join(SAMPLE_ROOT, "acme-cloud-migration");
    for (const fileName of [
      "sample-rfp-acme-cloud.md",
      "sample-company-profile-northstar.md",
    ]) {
      const content = fs.readFileSync(path.join(packDir, fileName), "utf-8");
      const wordCount = content.trim().split(/\s+/).length;
      expect(wordCount).toBeGreaterThan(150);
      expect(wordCount).toBeLessThan(1000);

      const result = await ingestionService.ingest({
        buffer: Buffer.from(content, "utf-8"),
        filename: fileName,
      });
      expect(result.success).toBe(true);
      const titles = new Set(
        result.document!.textBlocks.map((block) =>
          String(block.metadata?.sectionTitle ?? "")
        )
      );
      expect(titles.size).toBeGreaterThanOrEqual(3);
      for (const title of titles) {
        expect(title.startsWith("#")).toBe(false);
      }
    }
  });
});
