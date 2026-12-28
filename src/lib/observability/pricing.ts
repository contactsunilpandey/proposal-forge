export interface ModelPrice {
  modelPattern: string;
  version: string;
  inputUsdPerMillion: number;
  cachedInputUsdPerMillion: number;
  outputUsdPerMillion: number;
}

const DEFAULT_PRICES: ModelPrice[] = [
  { modelPattern: "gpt-4.1-mini", version: "2025-04-14", inputUsdPerMillion: 0.4, cachedInputUsdPerMillion: 0.1, outputUsdPerMillion: 1.6 },
  { modelPattern: "gemini-2.5-flash", version: "2026-01-01", inputUsdPerMillion: 0.3, cachedInputUsdPerMillion: 0.075, outputUsdPerMillion: 2.5 },
  { modelPattern: "gemini-3.5-flash-lite", version: "2026-12-01", inputUsdPerMillion: 0.1, cachedInputUsdPerMillion: 0.025, outputUsdPerMillion: 0.4 },
  { modelPattern: "gemini-3.5-flash", version: "2026-12-01", inputUsdPerMillion: 0.3, cachedInputUsdPerMillion: 0.075, outputUsdPerMillion: 2.5 },
];

export function configuredPrices(): ModelPrice[] {
  const raw = process.env.OPENAI_PRICING_JSON;
  if (!raw) return DEFAULT_PRICES;
  try {
    const parsed = JSON.parse(raw) as ModelPrice[];
    return Array.isArray(parsed) && parsed.length ? parsed : DEFAULT_PRICES;
  } catch {
    throw new Error("OPENAI_PRICING_JSON must be a valid JSON array");
  }
}

export function priceForModel(model: string): ModelPrice | null {
  return configuredPrices().find((price) => model === price.modelPattern || model.startsWith(`${price.modelPattern}-`)) ?? null;
}

export function estimateCostUsd(model: string, input: number, output: number, cached: number) {
  const price = priceForModel(model);
  if (!price) return { cost: 0, pricing: null };
  const uncached = Math.max(0, input - cached);
  const cost = (uncached * price.inputUsdPerMillion + cached * price.cachedInputUsdPerMillion + output * price.outputUsdPerMillion) / 1_000_000;
  return { cost, pricing: price };
}
