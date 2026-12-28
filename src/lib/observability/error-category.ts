/** Persist categories only: provider messages can contain confidential input. */
export function errorCategory(error: unknown): string {
  const e = error && typeof error === 'object' ? error as { name?: string; status?: number; code?: string; message?: string } : {};
  const message = typeof e.message === 'string' ? e.message : typeof error === 'string' ? error : '';
  if (/length limit was reached|output token limit|max(?:imum)? output tokens|finish_reason.{0,20}length/i.test(message)) return 'output_limit';
  if (e.status === 429) return 'rate_limit';
  if (e.status === 401 || e.status === 403) return 'authentication';
  if (e.status && e.status >= 500) return 'provider_unavailable';
  if (e.status === 400 || e.status === 422) return 'request_rejected';
  if (['AbortError','TimeoutError','APIConnectionTimeoutError'].includes(e.name ?? '') || e.code === 'ETIMEDOUT') return 'timeout';
  if (['APIConnectionError'].includes(e.name ?? '') || ['ECONNRESET','ECONNREFUSED','ENOTFOUND'].includes(e.code ?? '')) return 'connection';
  if (['ZodError','OutputParserException','SyntaxError'].includes(e.name ?? '')) return 'invalid_output';
  return 'unclassified_error';
}

/** Keep provider diagnostics useful without persisting messages or request content. */
export function errorTelemetryCode(error: unknown): string {
  const category = errorCategory(error);
  if (category !== 'request_rejected') return category;
  const e = error && typeof error === 'object' ? error as { status?: number; code?: unknown; param?: unknown } : {};
  const safeCode = typeof e.code === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(e.code) ? e.code : 'unspecified';
  const safeParam = typeof e.param === 'string' && /^(response_format|text\.format|model|max_(completion_)?tokens)(\.[a-z_]+)*$/.test(e.param)
    ? `:${e.param}` : '';
  return `${category}:${e.status}:${safeCode}${safeParam}`;
}
