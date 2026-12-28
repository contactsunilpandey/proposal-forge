// src/lib/limiter.ts

import Bottleneck from "bottleneck";

const GROQ_REQUEST_INTERVAL_MS = 65_000;
const GROQ_REQUEST_TIMEOUT_MS = 120_000;

export const groqLimiter = new Bottleneck({
  maxConcurrent: 1,

  // One request per Groq token window.
  minTime: GROQ_REQUEST_INTERVAL_MS,

  highWater: 50,
  strategy: Bottleneck.strategy.LEAK,
});

groqLimiter.on("queued", (info) => {
  console.log("[Groq limiter] Request queued", {
    queued: groqLimiter.queued(),
    jobId: info.options.id,
  });
});

groqLimiter.on("executing", (info) => {
  console.log("[Groq limiter] Starting request", {
    jobId: info.options.id,
  });
});

groqLimiter.on("failed", (error) => {
  console.error("[Groq limiter] Request failed", error);
});

export function rateLimitedGroqFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  return groqLimiter.schedule(async () => {
    /*
     * Create the timeout only when the queued job starts.
     *
     * Do not pass ChatGroq's original signal because it may already
     * have expired while waiting in the Bottleneck queue.
     */
    const controller = new AbortController();

    const timeout = setTimeout(() => {
      controller.abort();
    }, GROQ_REQUEST_TIMEOUT_MS);

    try {
      return await fetch(input, {
        ...init,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }
  });
}