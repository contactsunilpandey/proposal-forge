import { describe,it,expect } from "vitest";
import { resolveExecutionMode,assertMatchingProfile,type ExecutionSnapshot } from "./execution-policy";

describe("execution policy",()=>{
  it("keeps live chat direct for every policy",()=>{
    for(const policy of ["automatic","direct","background"] as const)
      for(const provider of ["openai","lmstudio","ollama","gemini","anthropic","xai"] as const)
        expect(resolveExecutionMode(policy,provider,"chat")).toBe("direct");
  });
  it("defaults local work to background and preserves the paid path",()=>{
    expect(resolveExecutionMode("automatic","lmstudio","workflow")).toBe("background");
    expect(resolveExecutionMode("automatic","openai","semantic_review")).toBe("direct");
    expect(resolveExecutionMode("background","openai","workflow")).toBe("background");
  });
  it("rejects profile drift before execution",()=>{
    const profile:ExecutionSnapshot={version:1,provider:"lmstudio",model:"local",evaluatorModel:"local",embeddingProfile:"nomic-768",guardrailPolicy:"none",executionMode:"background"};
    expect(()=>assertMatchingProfile(profile,{...profile,provider:"openai"})).toThrow("profile mismatch");
    expect(()=>assertMatchingProfile(profile,{...profile,embeddingProfile:"openai-1536"})).toThrow("profile mismatch");
    expect(()=>assertMatchingProfile(profile,{...profile})).not.toThrow();
  });
});
