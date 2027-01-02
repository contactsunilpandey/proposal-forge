// ## ⚠️ Warning Regarding Vector Dimensions
// Each embedding provider maps text to vector fields using varying dimension allocations: [2, 3] 

// * OpenAI (text-embedding-3-small): 1536 dimensions
// * Gemini (text-embedding-004): 768 dimensions
// * Ollama/LM Studio (nomic-embed-text): 768 dimensions [4, 5, 6] 

// Because  SQL table definition sets a rigid vector column shape:

// embedding vector(1536) -- Matches EMBEDDING_DIMENSIONS=1536

// If one switch EMBEDDING_PROVIDER to gemini, PostgreSQL will throw a dimension mismatch error (ERROR: vector dimensions do not match).
// ## How to fix the dimensions:

//    1. If using multiple providers sequentially: Drop and re-create your table's embedding column type to match your selected provider dimensions (e.g., changing it to vector(768) for Gemini).
//    2. If keeping table on 1536 dimensions: You must explicitly configure Gemini or Nomic embeddings to output matching dimensions if the underlying model supports output dimensionality alterations.


import { OpenAIEmbeddings } from "@langchain/openai";
import { runtimeProfile } from "@/lib/ai/runtime-profile";
import type { EmbeddingIndexProfile } from "@/lib/ai/embedding-profiles";


/**
 * Custom extension class to override LangChain's internal 
 * base64 encoding quirks when integrating with LM Studio.
 */
// class LMStudioEmbeddingsFix extends OpenAIEmbeddings {
//   // 1. We drop the strict 'override' keyword to satisfy the TS Compiler
//   _invocationParams() {
//     // 2. Safely tap the parent execution parameters via 'any' cast 
//     const params = (super._invocationParams as any)();
//     return {
//       ...params,
//       // Forces LM Studio to return pure numbers, stopping the 192 truncation bug
//       encoding_format: "float", 
//     };
//   }
// }

/**
 * Factory to return the selected LangChain Embedding Instance based on environment config
 */
export function getLangChainEmbeddingModel(indexProfile?: EmbeddingIndexProfile) {
  const runtime = runtimeProfile();
  const provider = indexProfile?.provider ?? runtime.embeddingProvider;
  const embeddingModel = indexProfile?.model ?? runtime.embeddingModel;
  const embeddingDimensions = indexProfile?.dimensions ?? runtime.embeddingDimensions;
  const embeddingBaseURL = indexProfile?.baseURL ?? runtime.embeddingBaseURL;
  const isActiveEmbeddingProvider = provider === runtime.embeddingProvider;

  switch (provider) {
    case 'openai':
      return new OpenAIEmbeddings({
        apiKey: isActiveEmbeddingProvider ? runtime.embeddingApiKey : process.env.OPENAI_API_KEY,
        modelName: embeddingModel,
        dimensions: embeddingDimensions,
      });

    case 'gemini':
      // Uses Gemini's OpenAI-compatible embeddings endpoint so `dimensions`
      // (Matryoshka outputDimensionality, e.g., 768 or 1536) is respected for gemini-embedding-001.
      return new OpenAIEmbeddings({
        apiKey: isActiveEmbeddingProvider
          ? runtime.embeddingApiKey
          : process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
        modelName: embeddingModel,
        dimensions: embeddingDimensions,
        configuration: {
          baseURL: embeddingBaseURL || process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai/",
        },
      });

    case 'ollama':
      return new OpenAIEmbeddings({
        apiKey: isActiveEmbeddingProvider ? runtime.embeddingApiKey : (process.env.OLLAMA_API_KEY || 'ollama'),
        modelName: embeddingModel,
        configuration: {
          baseURL: embeddingBaseURL,
        },
      });

    case 'lmstudio':
      // FIX: Uses LangChain's correct TypeScript parameter name 
      // Forces requests to be sent 1-by-1 to prevent LM Studio truncation errors
      // batchSize: 1,  
      return new OpenAIEmbeddings({
        apiKey: isActiveEmbeddingProvider ? runtime.embeddingApiKey : process.env.LMSTUDIO_API_KEY,
        modelName: embeddingModel,
        dimensions: embeddingDimensions,
        batchSize: 1, // Sends 1-by-1 to avoid array parsing issues on local endpoints

        // FIX: Enforces raw float arrays natively without triggering TypeScript errors
        encodingFormat: "float",
        configuration: {
          baseURL: embeddingBaseURL,
        },
      });

    default:
      throw new Error(`Unsupported EMBEDDING_PROVIDER: ${provider}`);
  }
}


export function getProviderDimensions(): number {
  return runtimeProfile().embeddingDimensions;
}
