import { z } from "zod";
import { runtimeSelection } from "./runtime-selection";

export const providerSchema = z.enum([
  "openai",
  "lmstudio",
  "ollama",
  "gemini",
  "anthropic",
  "grok",
  "xai",
  "openai_compatible",
]);
const embeddingProviderSchema = z.enum(["openai", "lmstudio", "ollama", "gemini"]);
export type AiProvider = z.infer<typeof providerSchema>;
export type EmbeddingProvider = z.infer<typeof embeddingProviderSchema>;

const localProviders = new Set<AiProvider>(["lmstudio", "ollama"]);

export function isLocalAiProvider(provider: AiProvider): boolean {
  return localProviders.has(provider);
}

export interface RuntimeProfile {
  name: string;
  provider: AiProvider;
  model: string;
  fastModel: string;
  baseURL?: string;
  apiKey: string;
  embeddingProvider: EmbeddingProvider;
  embeddingModel: string;
  embeddingDimensions: number;
  embeddingBaseURL?: string;
  embeddingApiKey: string;
  localOnly: boolean;
  promptProfile: "openai" | "small-local";
}

function positiveInteger(name: string, fallback: number) {
  const value = Number.parseInt(process.env[name] || String(fallback), 10);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer.`);
  return value;
}

function providerSpecificApiKey(provider: AiProvider): string {
  switch (provider) {
    case "openai":
      return process.env.OPENAI_API_KEY || "";
    case "lmstudio":
      return process.env.LMSTUDIO_API_KEY || "lmstudio";
    case "ollama":
      return process.env.OLLAMA_API_KEY || "ollama";
    case "gemini":
      return process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";
    case "anthropic":
      return process.env.ANTHROPIC_API_KEY || "";
    case "grok":
    case "xai":
      return process.env.XAI_API_KEY || "";
    case "openai_compatible":
      return process.env.AI_API_KEY || "";
  }
}

function providerSpecificFastModel(provider: AiProvider): string | undefined {
  switch (provider) {
    case "openai":
      return process.env.OPENAI_FAST_MODEL || undefined;
    case "gemini":
      return process.env.GEMINI_FAST_MODEL || undefined;
    case "anthropic":
      return process.env.ANTHROPIC_FAST_MODEL || undefined;
    case "grok":
    case "xai":
      return process.env.XAI_FAST_MODEL || undefined;
    default:
      return undefined;
  }
}

export function runtimeProfile(): RuntimeProfile {
  const selection = runtimeSelection();
  const configuredProvider = providerSchema.parse(process.env.AI_PROVIDER || "openai");
  const openaiSelected = selection === "openai" || selection === "openai-full";
  const geminiSelected = selection === "gemini" || selection === "gemini-full";
  const isSwitched = openaiSelected || geminiSelected;
  const provider = openaiSelected ? "openai" : geminiSelected ? "gemini" : configuredProvider;
  const defaultEmbeddingProvider = embeddingProviderSchema.safeParse(configuredProvider).success ? configuredProvider : "openai";
  const embeddingProvider = embeddingProviderSchema.parse(
    selection === "openai-full"
      ? "openai"
      : selection === "gemini-full"
        ? "gemini"
        : process.env.EMBEDDING_PROVIDER || defaultEmbeddingProvider,
  );
  const localOnly = isSwitched ? false : (process.env.AI_LOCAL_ONLY || "false").toLowerCase() === "true";
  if (localOnly && (!isLocalAiProvider(provider) || !["lmstudio", "ollama"].includes(embeddingProvider))) {
    throw new Error("AI_LOCAL_ONLY=true requires local model and embedding providers.");
  }
  const providerBaseURL = provider === "ollama"
    ? process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434/v1"
    : provider === "lmstudio"
      ? process.env.LMSTUDIO_BASE_URL || "http://127.0.0.1:1234/v1"
      : provider === "gemini"
        ? process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai/"
        : provider === "grok" || provider === "xai"
          ? process.env.XAI_BASE_URL || "https://api.x.ai/v1"
          : provider === "openai_compatible"
            ? process.env.AI_BASE_URL
            : provider === "anthropic"
              ? process.env.ANTHROPIC_BASE_URL
              : undefined;
  const baseURL = isSwitched ? providerBaseURL : (process.env.AI_BASE_URL || providerBaseURL);
  const embeddingBase = embeddingProvider === "ollama"
    ? process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434/v1"
    : process.env.LMSTUDIO_BASE_URL || "http://127.0.0.1:1234/v1";
  const defaultModel = provider === "lmstudio"
    ? "qwen/qwen3-4b-2507"
    : provider === "ollama"
      ? "qwen3:4b-instruct-2507-q4_K_M"
      : provider === "gemini"
        ? process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"
        : provider === "anthropic"
          ? process.env.ANTHROPIC_MODEL || "claude-sonnet-4-5"
          : provider === "grok" || provider === "xai"
            ? process.env.XAI_MODEL || "grok-4-fast-non-reasoning"
            : process.env.OPENAI_MODEL || "gpt-4.1-mini";
  const model = openaiSelected
    ? process.env.OPENAI_MODEL || "gpt-4.1-mini"
    : geminiSelected
      ? process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"
      : process.env.AI_MODEL || defaultModel;
  const fastModel = openaiSelected
    ? process.env.OPENAI_FAST_MODEL || model
    : geminiSelected
      ? process.env.GEMINI_FAST_MODEL || model
      : process.env.AI_FAST_MODEL || providerSpecificFastModel(provider) || model;
  const apiKey = isSwitched
    ? providerSpecificApiKey(provider)
    : process.env.AI_API_KEY || providerSpecificApiKey(provider);
  const embeddingApiKey = isSwitched
    ? providerSpecificApiKey(embeddingProvider)
    : process.env.EMBEDDING_API_KEY || (embeddingProvider === provider ? apiKey : providerSpecificApiKey(embeddingProvider));
  if (provider === "openai_compatible" && !baseURL) {
    throw new Error("AI_BASE_URL is required for AI_PROVIDER=openai_compatible.");
  }
  return {
    name: selection === "openai-full"
      ? "openai-full"
      : selection === "openai"
        ? "openai-chat"
        : selection === "gemini-full"
          ? "gemini-full"
          : selection === "gemini"
            ? "gemini-chat"
            : process.env.AI_PROFILE || (isLocalAiProvider(provider) ? "local" : provider),
    provider,
    model,
    fastModel,
    baseURL,
    apiKey,
    embeddingProvider,
    embeddingModel: selection === "openai-full"
      ? "text-embedding-3-small"
      : selection === "gemini-full"
        ? process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001"
        : process.env.EMBEDDING_MODEL || (embeddingProvider === "openai" ? "text-embedding-3-small" : embeddingProvider === "gemini" ? "gemini-embedding-001" : "text-embedding-nomic-embed-text-v1.5"),
    embeddingDimensions: selection === "openai-full"
      ? 1536
      : selection === "gemini-full"
        ? positiveInteger("GEMINI_EMBEDDING_DIMENSIONS", 768)
        : positiveInteger("EMBEDDING_DIMENSIONS", embeddingProvider === "openai" ? 1536 : 768),
    embeddingBaseURL: ["openai", "gemini"].includes(embeddingProvider) ? undefined : embeddingBase,
    embeddingApiKey,
    localOnly,
    promptProfile: isLocalAiProvider(provider) ? "small-local" : "openai",
  };
}
