//src/lib/costing/commercial-costing.repository.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";

// 1. Declare mock variables inside vi.hoisted so they safely bypass hoisting restrictions
const { query, retrieveDocuments } = vi.hoisted(() => {
  return {
    query: vi.fn(),
    retrieveDocuments: vi.fn(),
  };
});

// 2. Reference the hoisted mocks safely inside your factories
vi.mock("@/lib/db", () => ({
  pool: { query },
}));

vi.mock("@/lib/retrieval/retriever", () => ({ retrieveDocuments }));

// 3. Now it is completely safe to import the actual module under test
import { retrieveCommercialCosting } from "./commercial-costing.repository";

describe("retrieveCommercialCosting", () => {
  const ownerId = "00000000-0000-4000-8000-000000000001";
  beforeEach(() => {
    query.mockReset();
    retrieveDocuments.mockReset();
  });

  it("returns the exact headers and rows persisted for the proposal workbook", async () => {
    const headers = ["Service", "Quantity", "Amount"];
    const rows = [["Platform licence", "2", "1000"], ["Implementation", "1", "2500"]];

    query.mockResolvedValue({
      rows: [
        {
          document_id: "11111111-1111-1111-1111-111111111111",
          file_name: "02_DummyAcme_Commercial_Model.xlsx",
          table_id: "22222222-2222-2222-2222-222222222222",
          sheet_name: "Commercials",
          sheet_index: 0,
          table_name: "Pricing",
          range: "A1:C3",
          table_data: { headers, rows },
        },
      ],
    });

    const costing = await retrieveCommercialCosting({ proposalId: "proposal-123", ownerId });

    expect(costing).toMatchObject({
      status: "available",
      commercialDocumentId: "11111111-1111-1111-1111-111111111111",
      sourceFileName: "02_DummyAcme_Commercial_Model.xlsx",
      tables: [{ sheetName: "Commercials", headers, rows }],
    });
    expect(costing.tables[0].headers).toEqual(headers);
    expect(costing.tables[0].rows).toEqual(rows);
  });

  it("uses the structured SQL source and never semantic retrieval", async () => {
    query.mockResolvedValue({ rows: [] });

    await retrieveCommercialCosting({ proposalId: "proposal-123", ownerId });

    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain("FROM documents d");
    expect(sql).toContain("JOIN excel_workbooks ew");
    expect(sql).toContain("JOIN excel_sheets es");
    expect(sql).toContain("JOIN excel_tables et");
    expect(sql).toContain("d.document_type = 'commercial'");
    expect(sql).toContain("d.owner_id = $3::uuid");
    expect(params).toEqual(["proposal-123", null, ownerId]);
    expect(retrieveDocuments).not.toHaveBeenCalled();
  });

  it("returns a pending message, not fabricated pricing, when no workbook is linked", async () => {
    query.mockResolvedValue({ rows: [] });

    const costing = await retrieveCommercialCosting({ proposalId: "proposal-without-costing", ownerId });

    expect(costing).toEqual({
      status: "not_found",
      tables: [],
      proposalMarkdown:
        "## Commercial Pricing\n\nPricing is pending because no commercial workbook is linked to this proposal.",
    });
    expect(costing.proposalMarkdown).not.toMatch(/\$|₹|total|discount/i);
  });

  it("escapes pipes and line breaks while preserving source cell text", async () => {
    query.mockResolvedValue({
      rows: [
        {
          document_id: "11111111-1111-1111-1111-111111111111",
          file_name: "model.xlsx",
          table_id: "22222222-2222-2222-2222-222222222222",
          sheet_name: "Pricing",
          sheet_index: 0,
          table_name: "Rates",
          range: "A1:B2",
          table_data: {
            headers: ["Description", "Notes"],
            rows: [["Support | premium", "Year 1\nRenewal applies"]],
          },
        },
      ],
    });

    const costing = await retrieveCommercialCosting({ proposalId: "proposal-123", ownerId });

    expect(costing.proposalMarkdown).toContain("Support \\|");
    expect(costing.proposalMarkdown).toContain("Year 1<br>Renewal applies");
    expect(costing.proposalMarkdown).toContain("| Description | Notes |");
  });
});
