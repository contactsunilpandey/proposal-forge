import { ChatOpenAI } from "@langchain/openai";
import { ChatAnthropic } from "@langchain/anthropic";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { runtimeProfile } from "./runtime-profile";

const GEMINI_UNSUPPORTED_CONSTRAINTS = new Set([
  "minItems",
  "maxItems",
  "minLength",
  "maxLength",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "pattern",
  "format",
  "additionalProperties",
  "$schema",
  "$defs",
  "definitions",
  "default",
]);

function resolveJsonPointer(root: unknown, pointer: string): unknown {
  if (!pointer.startsWith("#/")) return undefined;
  let current: unknown = root;
  for (const segment of pointer.slice(2).split("/")) {
    const key = segment.replace(/~1/g, "/").replace(/~0/g, "~");
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/**
 * Normalizes JSON Schema emitted by Zod/LangChain into Gemini's OpenAPI 3.0
 * responseSchema subset: resolves $ref, converts `const` -> `enum`, converts
 * array `type: [T, "null"]` and nullable `anyOf` -> `nullable: true`, and strips
 * FSM-heavy length/range constraints. Full Zod validation still runs on the parsed output.
 */
export function sanitizeGeminiSchema(schema: unknown, root: unknown = schema, seenRefs = new Set<string>()): unknown {
  if (Array.isArray(schema)) return schema.map((item) => sanitizeGeminiSchema(item, root, seenRefs));
  if (!schema || typeof schema !== "object") return schema;

  const record = schema as Record<string, unknown>;

  if (typeof record.$ref === "string") {
    const ref = record.$ref;
    if (!seenRefs.has(ref)) {
      const target = resolveJsonPointer(root, ref);
      if (target && typeof target === "object") {
        const nextSeen = new Set(seenRefs);
        nextSeen.add(ref);
        return sanitizeGeminiSchema(target, root, nextSeen);
      }
    }
    return { type: "string" };
  }

  // Collapse anyOf: [T, { type: "null" }] -> { ...T, nullable: true }
  if (Array.isArray(record.anyOf)) {
    const nonNull = record.anyOf.filter(
      (branch) => !(branch && typeof branch === "object" && (branch as Record<string, unknown>).type === "null"),
    );
    const hasNull = nonNull.length < record.anyOf.length;
    if (nonNull.length === 1) {
      const merged = sanitizeGeminiSchema(nonNull[0], root, seenRefs);
      if (merged && typeof merged === "object" && !Array.isArray(merged)) {
        return {
          ...(record.description ? { description: record.description } : {}),
          ...(merged as Record<string, unknown>),
          ...(hasNull ? { nullable: true } : {}),
        };
      }
    }
  }

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (GEMINI_UNSUPPORTED_CONSTRAINTS.has(key)) continue;

    if (key === "const") {
      if (value === null) {
        out.type = "string";
        out.nullable = true;
      } else {
        out.type = typeof value === "number" ? "number" : typeof value === "boolean" ? "boolean" : "string";
        out.enum = [value];
      }
      continue;
    }

    if (key === "type" && Array.isArray(value)) {
      const nonNullTypes = value.filter((t) => t !== "null");
      if (nonNullTypes.length < value.length) out.nullable = true;
      out.type = nonNullTypes[0] ?? "string";
      continue;
    }

    if (key === "anyOf" && Array.isArray(value)) {
      const cleaned = value
        .filter((branch) => !(branch && typeof branch === "object" && (branch as Record<string, unknown>).type === "null"))
        .map((branch) => sanitizeGeminiSchema(branch, root, seenRefs));
      if (cleaned.length < value.length) out.nullable = true;
      out.anyOf = cleaned;
      continue;
    }

    out[key] = sanitizeGeminiSchema(value, root, seenRefs);
  }
  return out;
}

class GeminiChatModel extends ChatGoogleGenerativeAI {
  override invocationParams(options?: this["ParsedCallOptions"]) {
    const params = super.invocationParams(options);
    if (params.generationConfig?.responseSchema) {
      params.generationConfig.responseSchema = sanitizeGeminiSchema(
        params.generationConfig.responseSchema,
      ) as typeof params.generationConfig.responseSchema;
    }
    if (Array.isArray(params.tools)) {
      params.tools = params.tools.map((tool) => {
        if (!tool || typeof tool !== "object" || !("functionDeclarations" in tool) || !Array.isArray(tool.functionDeclarations)) {
          return tool;
        }
        return {
          ...tool,
          functionDeclarations: tool.functionDeclarations.map((decl) =>
            decl.parameters
              ? { ...decl, parameters: sanitizeGeminiSchema(decl.parameters) as typeof decl.parameters }
              : decl,
          ),
        };
      });
    }
    return params;
  }
}

function positiveInteger(name: string, fallback: number) {
  const value = Number.parseInt(process.env[name] || String(fallback), 10);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export function createConfiguredChatModel(kind: "primary" | "fast" = "primary", temperature = 0.2) {
  const profile = runtimeProfile();
  const model = kind === "fast" ? profile.fastModel : profile.model;
  const maxRetries = positiveInteger("AI_MAX_RETRIES", profile.localOnly ? 1 : positiveInteger("OPENAI_MAX_RETRIES", 3));
  const timeout = profile.promptProfile === "small-local"
    ? positiveInteger("LOCAL_AI_TIMEOUT_MS", 900_000)
    : positiveInteger("REMOTE_AI_TIMEOUT_MS", positiveInteger("OPENAI_TIMEOUT_MS", 120_000));
  const maxTokens = profile.promptProfile === "small-local"
    ? positiveInteger("LOCAL_AI_MAX_OUTPUT_TOKENS", 2048)
    : positiveInteger("REMOTE_AI_MAX_OUTPUT_TOKENS", positiveInteger("OPENAI_MAX_OUTPUT_TOKENS", 12_000));

  if (profile.provider === "anthropic") {
    return new ChatAnthropic({
      apiKey: profile.apiKey,
      model,
      temperature,
      maxRetries,
      maxTokens,
      clientOptions: { timeout },
      ...(profile.baseURL ? { anthropicApiUrl: profile.baseURL } : {}),
    });
  }

  if (profile.provider === "gemini") {
    return new GeminiChatModel({
      apiKey: profile.apiKey,
      model,
      temperature,
      maxRetries,
      maxOutputTokens: maxTokens,
    });
  }

  return new ChatOpenAI({
    apiKey: profile.apiKey,
    model,
    temperature,
    maxRetries,
    timeout,
    maxTokens,
    ...(profile.baseURL ? { configuration: { baseURL: profile.baseURL } } : {}),
  });
}

export function configuredModelName(kind: "primary" | "fast" = "primary") {
  const profile = runtimeProfile();
  return kind === "fast" ? profile.fastModel : profile.model;
}
