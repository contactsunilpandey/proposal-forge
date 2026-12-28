BEGIN;
CREATE TABLE IF NOT EXISTS workflow_workers (
 id uuid PRIMARY KEY,
 profile jsonb NOT NULL,
 heartbeat_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS workflow_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 proposal_id uuid NOT NULL REFERENCES threads(id),
 requested_by uuid NOT NULL REFERENCES app_users(id),
 idempotency_key uuid NOT NULL,
 action text NOT NULL,
 payload jsonb NOT NULL,
 profile jsonb NOT NULL,
 status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','waiting_for_input','completed','failed','cancelled')),
 attempt integer NOT NULL DEFAULT 0,
 maximum_attempts integer NOT NULL DEFAULT 3 CHECK(maximum_attempts BETWEEN 1 AND 10),
 available_at timestamptz NOT NULL DEFAULT now(),
 lease_owner uuid,
 lease_token uuid,
 lease_until timestamptz,
	cancellation_requested boolean NOT NULL DEFAULT false,
	error_code text,
	diagnostic jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(requested_by,idempotency_key)
);
ALTER TABLE workflow_jobs ADD COLUMN IF NOT EXISTS diagnostic jsonb;
CREATE UNIQUE INDEX IF NOT EXISTS one_active_workflow_job ON workflow_jobs(proposal_id) WHERE status IN ('queued','running');
CREATE INDEX IF NOT EXISTS workflow_jobs_ready ON workflow_jobs(available_at,created_at) WHERE status='queued';
CREATE TABLE IF NOT EXISTS workflow_audit_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 job_id uuid REFERENCES workflow_jobs(id),
 actor_id uuid REFERENCES app_users(id),
 event text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS workflow_execution_settings (
 id integer PRIMARY KEY CHECK(id=1),
 policy text NOT NULL CHECK(policy IN ('automatic','direct','background')),
 updated_by uuid REFERENCES app_users(id),
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO workflow_execution_settings(id,policy) VALUES(1,'direct') ON CONFLICT DO NOTHING;
COMMIT;
