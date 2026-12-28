BEGIN;

CREATE TABLE IF NOT EXISTS public.proposal_requirements (
  id text NOT NULL,
  proposal_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  classification text NOT NULL CHECK (classification IN ('mandatory','optional','informative','assumption')),
  statement text NOT NULL,
  lifecycle_status text NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active','superseded','merged','retired')),
  authoritative_evidence_ids text[] NOT NULL DEFAULT '{}',
  source_requirement_ids text[] NOT NULL DEFAULT '{}',
  supersedes_id text,
  merged_from_ids text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT 'workflow',
  PRIMARY KEY (proposal_id, id, version)
);

CREATE TABLE IF NOT EXISTS public.proposal_evidence_versions (
  proposal_id uuid NOT NULL,
  evidence_id text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  document_id uuid,
  file_name text NOT NULL,
  document_type text NOT NULL,
  source_location jsonb NOT NULL,
  content_fingerprint text NOT NULL,
  lifecycle_status text NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active','superseded','retired')),
  supersedes_evidence_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (proposal_id, evidence_id, version)
);

CREATE TABLE IF NOT EXISTS public.proposal_requirement_section_map (
  proposal_id uuid NOT NULL,
  requirement_id text NOT NULL,
  requirement_version integer NOT NULL,
  section_key text NOT NULL,
  resolution text NOT NULL CHECK (resolution IN ('addressed','excluded','unresolved')),
  evidence_ids text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (proposal_id, requirement_id, requirement_version, section_key)
);

CREATE TABLE IF NOT EXISTS public.proposal_quality_findings (
  proposal_id uuid NOT NULL,
  quality_run_id uuid NOT NULL,
  finding_id text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('blocking','warning','suggestion')),
  code text NOT NULL,
  message text NOT NULL,
  requirement_ids text[] NOT NULL DEFAULT '{}',
  evidence_ids text[] NOT NULL DEFAULT '{}',
  section_keys text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','accepted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (proposal_id, quality_run_id, finding_id)
);

CREATE INDEX IF NOT EXISTS idx_proposal_requirements_active ON public.proposal_requirements (proposal_id, lifecycle_status);
CREATE INDEX IF NOT EXISTS idx_proposal_quality_open ON public.proposal_quality_findings (proposal_id, severity, status);

COMMIT;
