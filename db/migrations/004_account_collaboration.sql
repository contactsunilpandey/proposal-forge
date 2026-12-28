BEGIN;

CREATE TABLE IF NOT EXISTS public.proposal_access (
  proposal_id uuid NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  permission text NOT NULL CHECK (permission IN ('viewer','editor','manager')),
  granted_by uuid REFERENCES public.app_users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (proposal_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_proposal_access_user ON public.proposal_access(user_id);
CREATE INDEX IF NOT EXISTS idx_proposal_access_proposal ON public.proposal_access(proposal_id);

COMMIT;
