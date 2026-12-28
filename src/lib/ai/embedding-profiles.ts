import { createHash } from "node:crypto";
import { z } from "zod";
import { runtimeProfile, type EmbeddingProvider, type RuntimeProfile } from "./runtime-profile";

const tableNameSchema = z.string().regex(/^[a-z][a-z0-9_]{0,62}$/);
const configuredProfileSchema = z.object({
  id: z.string().min(1).max(80),
  provider: z.enum(["openai", "lmstudio", "ollama", "gemini"]),
  model: z.string().min(1),
  dimensions: z.number().int().positive(),
  tableName: tableNameSchema,
  baseURL: z.string().url().optional(),
  chunkingVersion: z.string().min(1).default("v1"),
});

export interface EmbeddingIndexProfile {
  id: string;
  provider: EmbeddingProvider;
  model: string;
  dimensions: number;
  tableName: string;
  baseURL?: string;
  chunkingVersion: string;
}

export function stableEmbeddingProfileId(value: Pick<EmbeddingIndexProfile, "provider" | "model" | "dimensions" | "chunkingVersion">): string {
  const digest = createHash("sha256")
    .update([value.provider, value.model, value.dimensions, value.chunkingVersion].join("\u0000"))
    .digest("hex")
    .slice(0, 12);
  return `${value.provider}-${digest}`;
}

export function activeEmbeddingProfile(profile: RuntimeProfile = runtimeProfile()): EmbeddingIndexProfile {
  const chunkingVersion = process.env.EMBEDDING_CHUNKING_VERSION || "v1";
  const partial = {
    provider: profile.embeddingProvider,
    model: profile.embeddingModel,
    dimensions: profile.embeddingDimensions,
    chunkingVersion,
  };
  return {
    ...partial,
    id: process.env.EMBEDDING_PROFILE_ID || stableEmbeddingProfileId(partial),
    tableName: tableNameSchema.parse(process.env.EMBEDDING_INDEX_TABLE || "langchain_chunks"),
    baseURL: profile.embeddingBaseURL,
  };
}

/** Optional profiles coexist with the active profile; each must use its own table. */
export function configuredEmbeddingProfiles(profile: RuntimeProfile = runtimeProfile()): EmbeddingIndexProfile[] {
  const active = activeEmbeddingProfile(profile);
  const raw = process.env.EMBEDDING_PROFILES_JSON;
  const additional = raw ? z.array(configuredProfileSchema).parse(JSON.parse(raw)) : [];
  const profiles = [active, ...additional];
  const ids = new Set<string>();
  const tables = new Set<string>();
  for (const item of profiles) {
    if (ids.has(item.id)) throw new Error(`Duplicate embedding profile id: ${item.id}`);
    if (tables.has(item.tableName)) throw new Error(`Embedding profiles must not share table ${item.tableName}.`);
    ids.add(item.id);
    tables.add(item.tableName);
  }
  return profiles;
}
