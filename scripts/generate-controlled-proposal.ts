import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  AlignmentType, BorderStyle, Document, Footer, Header, HeadingLevel,
  Packer, PageBreak, PageNumber, Paragraph, TextRun,
} from "docx";
import { createDataTable, createStaticContents } from "../src/lib/proposal/docx-export";

async function main() {
const outputDirectory = resolve(process.argv[2] ?? "work/release1-qa");
await mkdir(outputDirectory, { recursive: true });

const sections = ["Executive Summary", "Understanding of Client Requirements", "Scope of Work", "Implementation Methodology and Timeline", "Assumptions, Dependencies and Exclusions", "Requirement Coverage Matrix", "Evidence and Traceability Register"];
const body = [
  new Paragraph({ text: "Northstar Operational Platform Proposal", heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER, spacing: { before: 2200, after: 320 } }),
  new Paragraph({ children: [new TextRun({ text: "Prepared for Northstar Industrial Systems Ltd.", size: 32, color: "2F75B5" })], alignment: AlignmentType.CENTER, spacing: { after: 800 } }),
  createDataTable(["Document Control", "Value"], [["Proposal reference", "NIS-OPS-2026-001"], ["Version", "1.0"], ["Date", "30 August 2026"], ["Status", "For client review"], ["Confidentiality", "Confidential - supplied solely for proposal evaluation"]]),
  new Paragraph({ children: [new PageBreak()] }),
  new Paragraph({ text: "Contents", heading: HeadingLevel.HEADING_1, keepNext: true }),
  ...createStaticContents(sections),
  new Paragraph({ children: [new PageBreak()] }),
  new Paragraph({ text: sections[0], heading: HeadingLevel.HEADING_1, keepNext: true }),
  new Paragraph("Northstar requires a configurable operational platform that preserves authoritative enterprise systems while improving workflow consistency, traceability, reporting, and controlled approvals across sites."),
  new Paragraph({ text: sections[1], heading: HeadingLevel.HEADING_1, keepNext: true }),
  createDataTable(["ID", "Requirement", "Response", "Status"], Array.from({ length: 18 }, (_, index) => [`REQ-${String(index + 1).padStart(3, "0")}`, `Configurable operational requirement ${index + 1} with enterprise integration and audit traceability`, "Proposed solution subject to validation during discovery and architecture", index % 4 === 0 ? "Clarification" : "Proposed"])),
  new Paragraph({ text: sections[2], heading: HeadingLevel.HEADING_1, keepNext: true }),
  new Paragraph("Phase 1 includes workflow and record management, configurable forms, approvals, source-document access, dashboards, notifications, audit history, role-based access, agreed integrations, and controlled initial data migration."),
  new Paragraph({ text: sections[3], heading: HeadingLevel.HEADING_1, keepNext: true }),
  createDataTable(["Phase", "Timing", "Deliverables", "Dependencies"], [["Discovery", "Weeks 1-4", "Validated requirements and process maps", "Client SME availability"], ["Architecture", "Weeks 5-6", "Architecture, security and interface contracts", "Interface documentation"], ["MVP", "Weeks 7-14", "Core workflows, audit and documents", "Architecture approval"], ["Integration", "Weeks 15-20", "ERP, IAM and repository integrations", "Test environments"], ["UAT and go-live", "Weeks 21-26", "Acceptance, deployment and hypercare", "Business availability"]]),
  new Paragraph({ text: sections[4], heading: HeadingLevel.HEADING_1, keepNext: true }),
  createDataTable(["Classification", "Statement"], [["Assumption", "Client subject-matter experts are available to validate processes and interfaces."], ["Dependency", "ERP, IAM and repository interfaces are available as described."], ["Exclusion", "Replacement of authoritative ERP and document repository systems is excluded."], ["Clarification", "Final data volumes, service levels and interface contracts remain to be agreed."]]),
  new Paragraph({ text: sections[5], heading: HeadingLevel.HEADING_1, keepNext: true }),
  new Paragraph("Every material requirement is addressed or explicitly excluded. The controlled fixture contains no unresolved blocking finding."),
  createDataTable(["Requirement", "Class", "Resolution", "Proposal sections", "Evidence"], Array.from({ length: 12 }, (_, index) => [`REQ-${String(index + 1).padStart(3, "0")}`, index < 10 ? "Mandatory" : "Informative", index === 11 ? "Excluded" : "Addressed", index < 6 ? "Understanding of Client Requirements" : "Scope of Work", `EV-${String(index + 1).padStart(3, "0")}`])),
  new Paragraph({ text: sections[6], heading: HeadingLevel.HEADING_1, keepNext: true }),
  new Paragraph("Only authoritative identifiers already attached to proposal content are shown. A client requirement establishes the requirement; it does not, by itself, prove supplier capability."),
  createDataTable(["ID", "Ver.", "Source", "Exact location", "Requirement IDs"], Array.from({ length: 14 }, (_, index) => [`EV-${String(index + 1).padStart(3, "0")}`, "1", index < 10 ? "Northstar Enterprise RFP.docx" : "Current State and Integration Appendix.pdf", index < 10 ? `page ${index + 2} | paragraph ${index + 4}` : `page ${index - 7} | table INT-01 | row ${index - 9}`, `REQ-${String(index + 1).padStart(3, "0")}`])),
];

const document = new Document({
  styles: { default: { document: { run: { font: "Aptos", size: 21, color: "222222" }, paragraph: { spacing: { line: 276, after: 120 } } }, heading1: { run: { font: "Aptos Display", size: 32, bold: true, color: "1F4E79" }, paragraph: { spacing: { before: 240, after: 140 } } }, title: { run: { font: "Aptos Display", size: 52, bold: true, color: "1F4E79" } } } },
  sections: [{ properties: { titlePage: true, page: { margin: { top: 1080, right: 1080, bottom: 1080, left: 1080, header: 540, footer: 540 } } }, headers: { first: new Header({ children: [] }), default: new Header({ children: [new Paragraph({ children: [new TextRun({ text: "Northstar Operational Platform Proposal", color: "666666", size: 17 })], alignment: AlignmentType.RIGHT, border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: "B4C6E7", space: 4 } } })] }) }, footers: { first: new Footer({ children: [] }), default: new Footer({ children: [new Paragraph({ children: [new TextRun({ text: "Confidential  |  ", color: "666666", size: 17 }), new TextRun({ children: ["Page ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES], color: "666666", size: 17 })], alignment: AlignmentType.CENTER })] }) }, children: body }],
});

await writeFile(resolve(outputDirectory, "controlled-release1-proposal.docx"), await Packer.toBuffer(document));
}

void main();
