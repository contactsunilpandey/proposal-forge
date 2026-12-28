BEGIN;

CREATE TABLE IF NOT EXISTS public.app_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  display_name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'author' CHECK (role IN ('author', 'manager', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  disabled_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.app_sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_app_sessions_user ON public.app_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_app_sessions_expiry ON public.app_sessions(expires_at);

ALTER TABLE public.threads ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES public.app_users(id);
ALTER TABLE public.threads ADD COLUMN IF NOT EXISTS ai_profile text;
CREATE INDEX IF NOT EXISTS idx_threads_owner ON public.threads(owner_id);

ALTER TABLE IF EXISTS public.documents ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES public.app_users(id);
ALTER TABLE IF EXISTS public.document_chunks ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES public.app_users(id);
CREATE INDEX IF NOT EXISTS idx_documents_owner ON public.documents(owner_id);
DO $$
BEGIN
  IF to_regclass('public.document_chunks') IS NOT NULL THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_document_chunks_owner ON public.document_chunks(owner_id)';
  END IF;
END $$;

COMMIT;
