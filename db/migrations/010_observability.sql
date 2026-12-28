CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.llm_usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key text NOT NULL UNIQUE,
  workflow_id text NOT NULL,
  node_name text NOT NULL,
  section_name text,
  provider text NOT NULL DEFAULT 'openai',
  model text NOT NULL,
  provider_request_id text,
  status text NOT NULL CHECK (status IN ('succeeded', 'failed')),
  usage_reported boolean NOT NULL DEFAULT false,
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  total_tokens integer NOT NULL DEFAULT 0,
  cached_input_tokens integer NOT NULL DEFAULT 0,
  reasoning_tokens integer NOT NULL DEFAULT 0,
  estimated_cost_usd numeric(12, 6) NOT NULL DEFAULT 0,
  pricing_version text,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_llm_usage_events_workflow_id
  ON public.llm_usage_events (workflow_id);

CREATE INDEX IF NOT EXISTS idx_llm_usage_events_created_at
  ON public.llm_usage_events (created_at DESC);

CREATE OR REPLACE VIEW public.llm_workflow_usage_summary AS
SELECT
  workflow_id,
  node_name,
  section_name,
  model,
  COALESCE(SUM(input_tokens), 0) AS input_tokens,
  COALESCE(SUM(output_tokens), 0) AS output_tokens,
  COALESCE(SUM(total_tokens), 0) AS total_tokens,
  COALESCE(SUM(cached_input_tokens), 0) AS cached_input_tokens,
  COALESCE(SUM(reasoning_tokens), 0) AS reasoning_tokens,
  COALESCE(SUM(estimated_cost_usd), 0) AS estimated_cost_usd,
  COUNT(*) AS event_count,
  COUNT(*) FILTER (WHERE NOT usage_reported) AS missing_usage_events
FROM public.llm_usage_events
GROUP BY workflow_id, node_name, section_name, model;
