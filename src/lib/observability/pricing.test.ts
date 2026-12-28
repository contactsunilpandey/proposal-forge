import { afterEach, describe, expect, it } from "vitest";
import { estimateCostUsd, priceForModel } from "./pricing";

describe("versioned model pricing", () => {
  afterEach(() => { delete process.env.OPENAI_PRICING_JSON; });
  it("prices cached input separately and preserves the price version", () => {
    const result = estimateCostUsd("gpt-4.1-mini", 1_000_000, 500_000, 200_000);
    expect(result.cost).toBeCloseTo(1.14);
    expect(result.pricing?.version).toBe("2025-04-14");
  });
  it("prices gemini-2.5-flash and gemini-3.5-flash-lite input, cached input, and output tokens", () => {
    const flash25 = estimateCostUsd("gemini-2.5-flash", 1_000_000, 200_000, 200_000);
    // 800k uncached * 0.30 + 200k cached * 0.075 + 200k output * 2.50 = 0.24 + 0.015 + 0.50 = 0.755
    expect(flash25.cost).toBeCloseTo(0.755);
    expect(flash25.pricing?.version).toBe("2026-01-01");

    const flash35Lite = estimateCostUsd("gemini-3.5-flash-lite", 1_000_000, 200_000, 200_000);
    // 800k uncached * 0.10 + 200k cached * 0.025 + 200k output * 0.40 = 0.08 + 0.005 + 0.08 = 0.165
    expect(flash35Lite.cost).toBeCloseTo(0.165);
    expect(flash35Lite.pricing?.version).toBe("2026-12-01");
  });
  it("returns an explicit unpriced result for unknown models", () => {
    expect(priceForModel("unknown")).toBeNull();
    expect(estimateCostUsd("unknown", 10, 10, 0)).toEqual({ cost: 0, pricing: null });
  });
});
