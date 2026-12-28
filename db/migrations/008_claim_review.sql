BEGIN;

CREATE TABLE IF NOT EXISTS public.proposal_claim_review_events (
  record_id text PRIMARY KEY,
  proposal_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('evaluation', 'decision_intent', 'decision_applied', 'escalation')),
  policy_version text NOT NULL,
  content_hash text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_claim_review_proposal ON public.proposal_claim_review_events(proposal_id, created_at);

CREATE OR REPLACE FUNCTION public.reject_claim_review_event_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Claim review events are immutable; append a new event';
END;
$$;
DROP TRIGGER IF EXISTS immutable_claim_review_events ON public.proposal_claim_review_events;
CREATE TRIGGER immutable_claim_review_events BEFORE UPDATE OR DELETE ON public.proposal_claim_review_events
FOR EACH ROW EXECUTE FUNCTION public.reject_claim_review_event_mutation();

COMMIT;
