//src/lib/knowledge-repository.ts
import { randomUUID } from "crypto";
import { pool } from "@/lib/db";

import type {
  ParsedDocument,
  DocumentSection,
  TextBlock,
  DocumentTable,
  DocumentFigure,
  SpreadsheetSheet,
} from "@/lib/ingestion/types/document-model";

export interface PersistedDocument {
  documentId: string;
  tableIds: Map<string, string>;
  figureIds: Map<string, string>;
}

export class PostgresKnowledgeRepository {
  async persistParsedDocument(
    document: ParsedDocument
  ): Promise<PersistedDocument> {
    const client = await pool.connect();

    const tableIds = new Map<string, string>();
    const figureIds = new Map<string, string>();

    const documentId = document.metadata.documentId;

    try {
      await client.query("BEGIN");

      // --------------------------------------------------
      // Document
      // --------------------------------------------------

      await client.query(
        `
        INSERT INTO documents (
          id,
          file_name,
          document_type,
          source_type,
          mime_type,
          version,
          metadata,
          owner_id
        )
        VALUES (
          $1,
          $2,
          $3,
          $4,
          $5,
          1,
          $6::jsonb,
          $7
        )
        ON CONFLICT (id)
        DO UPDATE SET
          file_name = EXCLUDED.file_name,
          document_type = EXCLUDED.document_type,
          source_type = EXCLUDED.source_type,
          mime_type = EXCLUDED.mime_type,
          metadata = EXCLUDED.metadata,
          owner_id = EXCLUDED.owner_id,
          updated_at = NOW()
        `,
        [
          documentId,
          document.metadata.filename,
          this.resolveDocumentType(
            document.metadata.docType
          ),
          this.resolveSourceType(
            document.metadata.docType
          ),
          document.metadata.mimeType ?? null,
          JSON.stringify(document.metadata),
          document.metadata.ownerId,
        ]
      );

      // --------------------------------------------------
      // Sections
      // --------------------------------------------------

      for (const section of document.sections) {
        await this.persistSection(
          client,
          documentId,
          section
        );
      }

      // --------------------------------------------------
      // Text blocks
      // --------------------------------------------------

      for (const block of document.textBlocks) {
        await this.persistTextBlock(
          client,
          documentId,
          block
        );
      }

      // --------------------------------------------------
      // Tables
      // --------------------------------------------------

      for (const table of document.tables) {
        const databaseTableId = randomUUID();

        tableIds.set(
          table.id,
          databaseTableId
        );

        await this.persistTable(
          client,
          documentId,
          table,
          databaseTableId
        );

        await this.persistTableElement(
          client,
          documentId,
          table,
          databaseTableId
        );
      }

      // --------------------------------------------------
      // Figures
      // --------------------------------------------------

      for (const figure of document.figures) {
        const databaseFigureId = randomUUID();

        figureIds.set(
          figure.id,
          databaseFigureId
        );

        await this.persistFigure(
          client,
          documentId,
          figure,
          databaseFigureId
        );

        await this.persistFigureElement(
          client,
          documentId,
          figure,
          databaseFigureId
        );
      }

      // --------------------------------------------------
      // Excel
      // --------------------------------------------------

      if (
        document.sheets &&
        document.sheets.length > 0
      ) {
        await this.persistSpreadsheet(
          client,
          document
        );
      }

      await client.query(
        `
        UPDATE documents
        SET updated_at = NOW()
        WHERE id = $1
        `,
        [documentId]
      );

      await client.query("COMMIT");

      return {
        documentId,
        tableIds,
        figureIds,
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  // ======================================================
  // Sections
  // ======================================================

  private async persistSection(
    client: any,
    documentId: string,
    section: DocumentSection
  ): Promise<void> {
    await client.query(
      `
      INSERT INTO document_sections (
        id,
        document_id,
        parent_section_id,
        section_number,
        title,
        level,
        section_order,
        metadata
      )
      VALUES (
        $1,
        $2,
        $3,
        $4,
        $5,
        $6,
        $7,
        $8::jsonb
      )
      ON CONFLICT (id)
      DO UPDATE SET
        parent_section_id = EXCLUDED.parent_section_id,
        title = EXCLUDED.title,
        level = EXCLUDED.level,
        section_order = EXCLUDED.section_order,
        metadata = EXCLUDED.metadata
      `,
      [
        section.id,
        documentId,
        section.parentSectionId ?? null,
        null,
        section.title,
        section.level,
        section.order,
        JSON.stringify({
          textBlockIds:
            section.textBlockIds,
        }),
      ]
    );
  }

  // ======================================================
  // Text blocks
  // ======================================================

  private async persistTextBlock(
    client: any,
    documentId: string,
    block: TextBlock
  ): Promise<void> {
    await client.query(
      `
      INSERT INTO document_content_elements (
        id,
        document_id,
        section_id,
        element_type,
        element_order,
        content,
        metadata
      )
      VALUES (
        $1,
        $2,
        $3,
        $4,
        $5,
        $6,
        $7::jsonb
      )
      ON CONFLICT (id)
      DO UPDATE SET
        section_id = EXCLUDED.section_id,
        element_type = EXCLUDED.element_type,
        element_order = EXCLUDED.element_order,
        content = EXCLUDED.content,
        metadata = EXCLUDED.metadata
      `,
      [
        block.id,
        documentId,
        block.sectionId ?? null,
        block.type,
        block.order,
        block.text,
        JSON.stringify({
          pageNumber:
            block.pageNumber ?? null,
          ...(block.metadata ?? {}),
        }),
      ]
    );
  }

  // ======================================================
  // Tables
  // ======================================================

  private async persistTable(
    client: any,
    documentId: string,
    table: DocumentTable,
    databaseTableId: string
  ): Promise<void> {
    await client.query(
      `
      INSERT INTO document_tables (
        id,
        document_id,
        section_id,
        title,
        table_data,
        metadata
      )
      VALUES (
        $1,
        $2,
        $3,
        $4,
        $5::jsonb,
        $6::jsonb
      )
      `,
      [
        databaseTableId,
        documentId,
        table.sectionId ?? null,
        table.title ?? null,

        JSON.stringify({
          headers: table.headers,
          rows: table.rows,
        }),

        JSON.stringify({
          sourceTableId: table.id,
          pageNumber:
            table.pageNumber ?? null,
          order: table.order,
          ...(table.metadata ?? {}),
        }),
      ]
    );
  }

  private async persistTableElement(
    client: any,
    documentId: string,
    table: DocumentTable,
    databaseTableId: string
  ): Promise<void> {
    await client.query(
      `
      INSERT INTO document_content_elements (
        id,
        document_id,
        section_id,
        element_type,
        element_order,
        table_id,
        metadata
      )
      VALUES (
        $1,
        $2,
        $3,
        'table',
        $4,
        $5,
        $6::jsonb
      )
      `,
      [
        randomUUID(),
        documentId,
        table.sectionId ?? null,
        table.order,
        databaseTableId,

        JSON.stringify({
          pageNumber:
            table.pageNumber ?? null,
        }),
      ]
    );
  }

  // ======================================================
  // Figures
  // ======================================================

  private async persistFigure(
    client: any,
    documentId: string,
    figure: DocumentFigure,
    databaseFigureId: string
  ): Promise<void> {
    await client.query(
      `
      INSERT INTO document_figures (
        id,
        document_id,
        section_id,
        figure_type,
        caption,
        storage_reference,
        metadata
      )
      VALUES (
        $1,
        $2,
        $3,
        $4,
        $5,
        $6,
        $7::jsonb
      )
      `,
      [
        databaseFigureId,
        documentId,
        figure.sectionId ?? null,
        this.resolveFigureType(
          figure.type
        ),
        figure.caption ?? null,
        figure.storagePath ?? null,

        JSON.stringify({
          sourceFigureId: figure.id,
          fileName:
            figure.fileName ?? null,
          pageNumber:
            figure.pageNumber ?? null,
          order: figure.order,
          ...(figure.metadata ?? {}),
        }),
      ]
    );
  }

  private async persistFigureElement(
    client: any,
    documentId: string,
    figure: DocumentFigure,
    databaseFigureId: string
  ): Promise<void> {
    await client.query(
      `
      INSERT INTO document_content_elements (
        id,
        document_id,
        section_id,
        element_type,
        element_order,
        figure_id,
        metadata
      )
      VALUES (
        $1,
        $2,
        $3,
        'figure',
        $4,
        $5,
        $6::jsonb
      )
      `,
      [
        randomUUID(),
        documentId,
        figure.sectionId ?? null,
        figure.order,
        databaseFigureId,

        JSON.stringify({
          pageNumber:
            figure.pageNumber ?? null,
        }),
      ]
    );
  }

  // ======================================================
  // Excel
  // ======================================================

  private async persistSpreadsheet(
    client: any,
    document: ParsedDocument
  ): Promise<void> {
    const documentId =
      document.metadata.documentId;

    const workbookResult =
      await client.query(
        `
        INSERT INTO excel_workbooks (
          id,
          document_id,
          metadata
        )
        VALUES (
          $1,
          $2,
          $3::jsonb
        )
        ON CONFLICT (document_id)
        DO UPDATE SET
          metadata = EXCLUDED.metadata
        RETURNING id
        `,
        [
          randomUUID(),
          documentId,

          JSON.stringify({
            fileName:
              document.metadata.filename,
          }),
        ]
      );

    const workbookId =
      workbookResult.rows[0].id;

    /*
     * Re-persisting the same document must replace its spreadsheet children,
     * otherwise removed or re-detected table regions would leave stale rows.
     */
    await client.query(
      `
      DELETE FROM excel_tables
      WHERE sheet_id IN (
        SELECT id
        FROM excel_sheets
        WHERE workbook_id = $1
      )
      `,
      [workbookId]
    );

    await client.query(
      `
      DELETE FROM excel_sheets
      WHERE workbook_id = $1
      `,
      [workbookId]
    );

    const sheetIdsByOrder =
      new Map<number, string>();

    for (const sheet of document.sheets ?? []) {
      const sheetResult =
        await client.query(
          `
          INSERT INTO excel_sheets (
            id,
            workbook_id,
            sheet_name,
            sheet_index,
            metadata
          )
          VALUES (
            $1,
            $2,
            $3,
            $4,
            $5::jsonb
          )
          ON CONFLICT (
            workbook_id,
            sheet_index
          )
          DO UPDATE SET
            sheet_name = EXCLUDED.sheet_name,
            metadata = EXCLUDED.metadata
          RETURNING id
          `,
          [
            randomUUID(),
            workbookId,
            sheet.name,
            sheet.order,

            JSON.stringify(
              sheet.metadata ?? {}
            ),
          ]
        );

      const sheetId =
        sheetResult.rows[0].id;

      sheetIdsByOrder.set(
        sheet.order,
        sheetId
      );
    }

    /*
     * Persist every detected table independently. This supports both one
     * table per worksheet and multiple table regions on the same worksheet.
     */
    for (const table of document.tables) {
      const metadataSheetOrder =
        table.metadata?.sheetOrder;

      const sheetOrder =
        table.sheetOrder ??
        (typeof metadataSheetOrder === "number"
          ? metadataSheetOrder
          : undefined);

      if (sheetOrder === undefined) {
        throw new Error(
          `Spreadsheet table "${table.title ?? table.id}" ` +
          `does not contain a sheetOrder.`
        );
      }

      const sheetId =
        sheetIdsByOrder.get(sheetOrder);

      if (!sheetId) {
        throw new Error(
          `No persisted worksheet was found for table ` +
          `"${table.title ?? table.id}" at sheet order ${sheetOrder}.`
        );
      }

      await client.query(
        `
        INSERT INTO excel_tables (
          id,
          sheet_id,
          table_name,
          range,
          table_data,
          metadata
        )
        VALUES (
          $1,
          $2,
          $3,
          $4,
          $5::jsonb,
          $6::jsonb
        )
        `,
        [
          randomUUID(),
          sheetId,
          table.title ??
            table.sheetName ??
            null,
          table.range ?? null,

          JSON.stringify({
            headers: table.headers,
            rows: table.rows,
          }),

          JSON.stringify({
            sourceTableId: table.id,
            tableOrder: table.order,
            sheetName:
              table.sheetName ?? null,
            sheetOrder,
            range: table.range ?? null,
            ...(table.metadata ?? {}),
          }),
        ]
      );
    }
  }

  // ======================================================
  // Helpers
  // ======================================================

  private resolveDocumentType(
    docType?: string | null
  ): string {
    switch (docType) {
      case "client_rfp":
        return "rfp";

      case "historical_proposal":
        return "proposal";

      case "company_kb":
      case "knowledge_base": 
        return "company_kb";

      case "commercial":
        return "commercial";

      default:
        return "other";
    }
  }

  private resolveSourceType(
    docType?: string | null
  ): string {
    switch (docType) {
      case "client_rfp":
        return "client";

      case "historical_proposal":
        return "historical";

      case "company_kb":
      case "commercial":
      case "knowledge_base":
        return "company";

      default:
        return "internal";
    }
  }

  private resolveFigureType(
    type: DocumentFigure["type"]
  ): string {
    switch (type) {
      case "architecture_diagram":
        return "architecture";

      case "gantt_chart":
        return "gantt";

      default:
        return type;
    }
  }
}

export const knowledgeRepository =
  new PostgresKnowledgeRepository();
