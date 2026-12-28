BEGIN;

ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS archived_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_documents_owner_active ON public.documents(owner_id,document_type) WHERE archived_at IS NULL;

UPDATE public.langchain_chunks
SET metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{active}','true'::jsonb,true)
WHERE NOT (COALESCE(metadata,'{}'::jsonb) ? 'active');

COMMIT;
