import { describe, expect, it } from "vitest";
import { Document, Packer } from "docx";
import JSZip from "jszip";
import { clientFacingCommercialRows, clientFacingCommercialTable, clientFacingCommercialTitle, createDataTable, createStaticContents, formatCommercialRows } from "@/lib/proposal/docx-export";

describe("professional DOCX export", () => {
  it("uses client-facing commercial titles and deterministic USD/percentage formatting", () => {
    expect(clientFacingCommercialTitle("10_Pricing_Summary")).toBe("Pricing Summary");
    expect(formatCommercialRows(["Metric", "Value"], [
      ["Implementation gross", "774684"],
      ["Target margin", "0.28"],
    ])).toEqual([
      ["Implementation gross", "USD 774,684"],
      ["Target margin", "28%"],
    ]);
  });

  it("removes internal margin targets from client-facing commercial tables", () => {
    expect(clientFacingCommercialRows([
      ["Base cost", "717300"],
      ["Target gross margin", "0.28"],
      ["Indicative client price", "1075950"],
    ])).toEqual([
      ["Base cost", "717300"],
      ["Indicative client price", "1075950"],
    ]);
  });

  it("removes all known internal pricing mechanics from client-facing tables", () => {
    expect(clientFacingCommercialRows([
      ["Implementation gross", "774684"],
      ["Target margin", "0.28"],
      ["Final offered price", "989874"],
    ])).toEqual([["Final offered price", "989874"]]);
    expect(clientFacingCommercialTable(
      ["Role", "Total Days", "Blended Rate", "Base Cost"],
      [["Developer", "500", "286", "143000"]],
    )).toEqual({ headers: ["Role", "Total Days"], rows: [["Developer", "500"]] });
  });

  it("uses fixed DXA geometry, repeats headers, and allows long body rows to paginate", async () => {
    const table = createDataTable(["A", "B"], [["one", "two"]]);
    const doc = new Document({ sections: [{ children: [table] }] });
    const zip = await JSZip.loadAsync(await Packer.toBuffer(doc));
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(xml).toContain("w:tblHeader");
    expect(xml.match(/w:cantSplit/g)).toHaveLength(2);
    expect(xml).toContain('w:tblLayout w:type="fixed"');
    expect(xml).toContain('w:tblW w:type="dxa" w:w="9360"');
    expect(xml).not.toContain('w:tblW w:type="pct"');
  });

  it("allows only genuinely oversized table rows to split", async () => {
    const table = createDataTable(["A"], [["word ".repeat(200)]]);
    const doc = new Document({ sections: [{ children: [table] }] });
    const zip = await JSZip.loadAsync(await Packer.toBuffer(doc));
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(xml).toContain('w:cantSplit w:val="false"');
  });

  it("creates a populated deterministic contents page without field refresh", () => {
    const contents = createStaticContents(["Executive Summary", "Scope of Work"]);
    expect(contents).toHaveLength(2);
  });
});
