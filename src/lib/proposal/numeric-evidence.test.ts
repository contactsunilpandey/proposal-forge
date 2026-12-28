import { describe, expect, it } from "vitest";
import { materialNumericValues } from "./numeric-evidence";

describe("materialNumericValues", () => {
  it("excludes structural phase, stage, requirement, and milestone identifiers", () => {
    expect(materialNumericValues("Perform upfront data profiling during Phase 1 discovery.")).toEqual([]);
    expect(materialNumericValues("Stage 2 and Wave 3 cover Tier 1 systems under REQ-N002, M1, and G2.")).toEqual([]);
    expect(materialNumericValues("1. Complete Milestone 2 sign-off in Release 1 Sprint 4 Quarter 2.")).toEqual([]);
  });

  it("extracts real material numbers alongside structural labels", () => {
    expect(materialNumericValues("Phase 1 completes in 4 weeks with 99.9% availability and 250k records.")).toEqual([
      "4",
      "99.9",
      "250000",
    ]);
    expect(materialNumericValues("Target RPO <= 1h and RTO <= 4h for 1,000 concurrent users at $10,000.")).toEqual([
      "1",
      "4",
      "1000",
      "10000",
    ]);
  });
});
