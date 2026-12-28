import { describe, expect, it } from "vitest";
import { toJsonSchema } from "@langchain/core/utils/json_schema";
import { buildClaimBatchSchema, mapClaimBatchResult } from "./claim-review-model";
import { sanitizeGeminiSchema } from "@/lib/ai/chat-model";

describe("claim-review-model batch schema", () => {
  it("keeps batch JSON schema size constant for 1 vs 8 passages and sanitizes cleanly for Gemini", () => {
    const singleSchema = sanitizeGeminiSchema(toJsonSchema(buildClaimBatchSchema(["p0"])));
    const eightSchema = sanitizeGeminiSchema(
      toJsonSchema(buildClaimBatchSchema(["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7"])),
    );

    const singleText = JSON.stringify(singleSchema);
    const eightText = JSON.stringify(eightSchema);

    // Array schema only adds the enum strings p1..p7 instead of duplicating the full 15-field schema 8x.
    expect(eightText.length - singleText.length).toBeLessThan(120);
    expect(eightText).not.toContain('"$ref"');
    expect(eightText).not.toContain('"const"');
    expect((eightSchema as { properties?: Record<string, unknown> }).properties).toHaveProperty("reviews");
  });

  it("maps batch reviews back to passage locations and preserves missing/duplicate slots", () => {
    const slots = [
      { slot: "p0", location: "scope.blocks[0].text" },
      { slot: "p1", location: "scope.blocks[1].text" },
      { slot: "p2", location: "scope.blocks[2].text" },
    ];
    const mapped = mapClaimBatchResult(slots, {
      reviews: [
        { slot: "p0", claims: [{ classification: "neutral" }] },
        { slot: "p0", claims: [{ classification: "neutral" }] },
      ],
    });
    expect(mapped.reviews).toEqual([
      { location: "scope.blocks[0].text", claims: [{ classification: "neutral" }] },
      { location: "scope.blocks[0].text", claims: [{ classification: "neutral" }] },
    ]);
  });
});
