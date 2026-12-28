-- ============================================================
-- Phase 2: PostgreSQL Knowledge Model
-- ============================================================

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================
-- 1. Documents
-- ============================================================

CREATE TABLE IF NOT EXISTS documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    file_name TEXT NOT NULL,

    document_type TEXT NOT NULL,
    source_type TEXT NOT NULL,

    mime_type TEXT,
    version INTEGER NOT NULL DEFAULT 1,

    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT documents_document_type_chk
        CHECK (
            document_type IN (
                'rfp',
                'proposal',
                'company_kb',
                'commercial',
                'technical_appendix',
                'other'
            )
        ),

    CONSTRAINT documents_source_type_chk
        CHECK (
            source_type IN (
                'client',
                'company',
                'historical',
                'internal'
            )
        )
);

CREATE INDEX IF NOT EXISTS idx_documents_type
    ON documents(document_type);

CREATE INDEX IF NOT EXISTS idx_documents_source_type
    ON documents(source_type);


-- ============================================================
-- 2. Document Sections
-- ============================================================

CREATE TABLE IF NOT EXISTS document_sections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    document_id UUID NOT NULL
        REFERENCES documents(id)
        ON DELETE CASCADE,

    parent_section_id UUID
        REFERENCES document_sections(id)
        ON DELETE CASCADE,

    section_number TEXT,
    title TEXT NOT NULL,

    level INTEGER NOT NULL DEFAULT 1,

    section_order INTEGER NOT NULL DEFAULT 0,

    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_document_sections_document
    ON document_sections(document_id);

CREATE INDEX IF NOT EXISTS idx_document_sections_parent
    ON document_sections(parent_section_id);


-- ============================================================
-- 3. Content Elements
-- ============================================================

CREATE TABLE IF NOT EXISTS document_content_elements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    document_id UUID NOT NULL
        REFERENCES documents(id)
        ON DELETE CASCADE,

    section_id UUID
        REFERENCES document_sections(id)
        ON DELETE CASCADE,

    element_type TEXT NOT NULL,

    element_order INTEGER NOT NULL DEFAULT 0,

    content TEXT,

    table_id UUID,

    figure_id UUID,

    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT document_content_elements_type_chk
        CHECK (
            element_type IN (
                'paragraph',
                'table',
                'figure',
                'image',
                'chart'
            )
        )
);

CREATE INDEX IF NOT EXISTS idx_content_elements_section
    ON document_content_elements(section_id);

CREATE INDEX IF NOT EXISTS idx_content_elements_document
    ON document_content_elements(document_id);


-- ============================================================
-- 4. DOCX / Generic Tables
-- ============================================================

CREATE TABLE IF NOT EXISTS document_tables (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    document_id UUID NOT NULL
        REFERENCES documents(id)
        ON DELETE CASCADE,

    section_id UUID
        REFERENCES document_sections(id)
        ON DELETE SET NULL,

    title TEXT,

    table_data JSONB NOT NULL DEFAULT '{}'::jsonb,

    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_document_tables_document
    ON document_tables(document_id);

CREATE INDEX IF NOT EXISTS idx_document_tables_section
    ON document_tables(section_id);


-- ============================================================
-- 5. Figures / Images / Charts
-- ============================================================

CREATE TABLE IF NOT EXISTS document_figures (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    document_id UUID NOT NULL
        REFERENCES documents(id)
        ON DELETE CASCADE,

    section_id UUID
        REFERENCES document_sections(id)
        ON DELETE SET NULL,

    figure_type TEXT NOT NULL,

    caption TEXT,

    storage_reference TEXT,

    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT document_figures_type_chk
        CHECK (
            figure_type IN (
                'image',
                'chart',
                'gantt',
                'architecture',
                'diagram',
                'screenshot',
                'other'
            )
        )
);

CREATE INDEX IF NOT EXISTS idx_document_figures_document
    ON document_figures(document_id);

CREATE INDEX IF NOT EXISTS idx_document_figures_section
    ON document_figures(section_id);


-- ============================================================
-- 6. Excel Workbook
-- ============================================================

CREATE TABLE IF NOT EXISTS excel_workbooks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    document_id UUID NOT NULL
        REFERENCES documents(id)
        ON DELETE CASCADE,

    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT excel_workbooks_document_unique
        UNIQUE(document_id)
);


-- ============================================================
-- 7. Excel Sheets
-- ============================================================

CREATE TABLE IF NOT EXISTS excel_sheets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    workbook_id UUID NOT NULL
        REFERENCES excel_workbooks(id)
        ON DELETE CASCADE,

    sheet_name TEXT NOT NULL,

    sheet_index INTEGER NOT NULL,

    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE(workbook_id, sheet_index)
);

CREATE INDEX IF NOT EXISTS idx_excel_sheets_workbook
    ON excel_sheets(workbook_id);


-- ============================================================
-- 8. Excel Tables
-- ============================================================

CREATE TABLE IF NOT EXISTS excel_tables (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    sheet_id UUID NOT NULL
        REFERENCES excel_sheets(id)
        ON DELETE CASCADE,

    table_name TEXT,

    range TEXT,

    table_data JSONB NOT NULL DEFAULT '{}'::jsonb,

    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_excel_tables_sheet
    ON excel_tables(sheet_id);


-- ============================================================
-- 9. Knowledge Chunks
--
-- IMPORTANT:
-- This is NOT the LangGraph checkpoint table.
-- This represents application knowledge.
--
-- Keep the vector dimension aligned with the existing
-- embedding model. Do NOT change it blindly.
-- ============================================================

CREATE TABLE IF NOT EXISTS document_chunks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    document_id UUID NOT NULL
        REFERENCES documents(id)
        ON DELETE CASCADE,

    section_id UUID
        REFERENCES document_sections(id)
        ON DELETE SET NULL,

    content TEXT NOT NULL,

    content_type TEXT NOT NULL DEFAULT 'text',

    chunk_index INTEGER,

    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,

    -- Reference to the corresponding LangChain vector record.
    langchain_chunk_id UUID,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_document_chunks_document
    ON document_chunks(document_id);

CREATE INDEX IF NOT EXISTS idx_document_chunks_section
    ON document_chunks(section_id);

CREATE INDEX IF NOT EXISTS idx_document_chunks_metadata
    ON document_chunks
    USING GIN(metadata);



ALTER TABLE document_content_elements
DROP CONSTRAINT IF EXISTS document_content_elements_type_chk;

ALTER TABLE document_content_elements
ADD CONSTRAINT document_content_elements_type_chk
CHECK (
  element_type IN (
    'heading',
    'paragraph',
    'caption',
    'table',
    'figure',
    'image',
    'chart',
    'sheet',
    'page'
  )
);