import { z } from "zod";
import { gapHandlingSchema } from "@/lib/workflow/gap-analysis";

export const reviewDraftSchema = z.object({
  answers: z.record(z.string(), z.string().max(20000)).default({}),
  gaps: z
    .record(
      z.string(),
      z.object({
        handling: gapHandlingSchema,
        resolution: z.string().max(20000).nullable(),
      }),
    )
    .default({}),
  feedback: z.record(z.string(), z.string().max(20000)).default({}),
  quality: z
    .record(
      z.string(),
      z.object({
        action: z.enum([
          "unresolved",
          "remove_claim",
          "revise",
          "convert_to_assumption",
          "manager_authorize",
          "acknowledge_warning",
        ]),
        note: z.string().optional(),
        replacementText: z.string().max(20000).optional(),
        reviewerInstruction: z.string().max(20000).optional(),
        semanticKey: z.string().optional(),
        findingFingerprint: z.string().optional(),
      }),
    )
    .default({}),
  mappings: z
    .record(
      z.string(),
      z.object({
        sectionKey: z.string().nullable(),
        resolution: z.enum(["addressed", "excluded", "unresolved"]),
      }),
    )
    .default({}),
  position: z.string().default(""),
  managerTab: z.enum(["quality", "coverage", "editorial", "sections", "history", "readiness"]).default("quality"),
  revisit: z.array(z.string()).default([]),
});
export type ReviewDraft = z.infer<typeof reviewDraftSchema>;
export interface SavedReview {
  draft: ReviewDraft;
  savedAt: string;
  submittedBasis?: string;
  totals?: {
    priority: number;
    gaps: number;
    quality: number;
    editorial: number;
  };
}
export interface ReviewWorkspace {
  clarification?: SavedReview;
  manager?: SavedReview;
}
export const emptyReviewDraft = (): ReviewDraft => ({
  answers: {},
  gaps: {},
  feedback: {},
  quality: {},
  mappings: {},
  position: "",
  managerTab: "quality",
  revisit: [],
});

/** Stable serialization makes readiness independent of object insertion order. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object")
    return (
      "{" +
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => JSON.stringify(k) + ":" + canonical(v))
        .join(",") +
      "}"
    );
  return JSON.stringify(value) ?? "null";
}
