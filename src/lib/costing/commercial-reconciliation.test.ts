import { describe, expect, it } from "vitest";
import { reconcileCommercialTables } from "./commercial-reconciliation";
import type { CostingSourceTable } from "./commercial-costing.repository";

const table = (name: string, headers: string[], rows: string[][]): CostingSourceTable => ({
  tableId: name, sheetName: name, sheetIndex: 0, tableName: name, range: null, headers, rows,
});

describe("commercial reconciliation", () => {
  it("uses each location's rate and recomputes dependent totals", () => {
    const result = reconcileCommercialTables([
      table("Rates", ["Role", "India/day", "Singapore/day", "Germany/day"], [["Program Manager", "420", "650", "720"]]),
      table("Effort", ["Role", "India Days", "SG Days", "DE Days", "Total Days", "Blended Rate", "Base Cost"], [["Program Manager", "95", "10", "0", "105", "420", "44100"]]),
      table("Assumptions", ["Parameter", "Value"], [["Contingency %", "0.08"], ["Target gross margin %", "0.28"]]),
      table("Summary", ["Metric", "Value"], [["Implementation gross", "0"], ["Indicative price", "0"]]),
    ]);
    expect(result.tables[1].rows[0]).toEqual(["Program Manager", "95", "10", "0", "105", "441.90", "46400"]);
    expect(result.tables[3].rows).toEqual([["Implementation gross", "50112"], ["Indicative price", "69600"]]);
    expect(result.corrections[0]).toMatch(/44100 to 46400/);
  });

  it("leaves unrelated workbooks unchanged", () => {
    const input = [table("Fees", ["Item", "Amount"], [["Support", "1000"]])];
    expect(reconcileCommercialTables(input)).toEqual({ tables: input, corrections: [] });
  });

  it("deterministically applies a workbook-defined discount and exposes the final offered price", () => {
    const result = reconcileCommercialTables([
      table("Rates", ["Role", "India/day", "Singapore/day", "Germany/day"], [["Program Manager", "420", "650", "720"]]),
      table("Effort", ["Role", "India Days", "SG Days", "DE Days", "Total Days", "Blended Rate", "Base Cost"], [["Program Manager", "95", "10", "0", "105", "420", "44100"]]),
      table("Assumptions", ["Parameter", "Value"], [["Contingency %", "0.08"], ["Target gross margin %", "0.28"], ["Discount threshold", "50000"], ["Discount %", "8"]]),
      table("Summary", ["Metric", "Value"], [["Implementation gross", "0"], ["Indicative price", "0"]]),
    ]);
    expect(result.tables[3].rows).toEqual([
      ["Implementation gross", "50112"],
      ["Indicative price", "69600"],
      ["Discount applicability", "Applicable"],
      ["Discount rate", "0.08"],
      ["Discount amount", "5568"],
      ["Final offered price", "64032"],
    ]);
  });

  it("selects the highest applicable implementation discount from a separate discount table", () => {
    const result = reconcileCommercialTables([
      table("Rates", ["Role", "India/day", "Singapore/day", "Germany/day"], [["Program Manager", "420", "650", "720"]]),
      table("Effort", ["Role", "India Days", "SG Days", "DE Days", "Total Days", "Blended Rate", "Base Cost"], [["Program Manager", "2000", "0", "0", "0", "0", "0"]]),
      table("Assumptions", ["Parameter", "Value"], [["Contingency %", "0"], ["Target gross margin %", "0"]]),
      table("Discounts", ["Condition", "Discount"], [["Implementation >= 500k", "5%"], ["Implementation >= 750k", "8%"], ["Three-year support", "10%"]]),
      table("Summary", ["Metric", "Value"], [["Implementation gross", "0"], ["Indicative price", "0"]]),
    ]);
    expect(result.tables[4].rows).toContainEqual(["Discount rate", "0.08"]);
    expect(result.tables[4].rows).toContainEqual(["Final offered price", "772800"]);
  });
});
