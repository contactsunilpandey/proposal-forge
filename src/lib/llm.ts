// src/lib/llm.ts
import { createOpenAI } from '@ai-sdk/openai';
import { runtimeProfile } from '@/lib/ai/runtime-profile';

/**
 * Returns a provider-agnostic model instance based on environment variables.
 */
export function getLanguageModel() {
  const profile = runtimeProfile();
  const provider = profile.provider;

  switch (provider) {
    case 'ollama': {
      // Ollama provides an OpenAI-compatible endpoint at /v1
      const ollama = createOpenAI({
        baseURL: profile.baseURL,
        apiKey: 'ollama', // dummy key required by SDK
      });
      return ollama(profile.model);
    }

    case 'lmstudio': {
      // LM Studio provides an OpenAI-compatible endpoint at /v1
      const lmstudio = createOpenAI({
        baseURL: profile.baseURL,
        apiKey: process.env.LMSTUDIO_API_KEY,
      });
      return lmstudio(profile.model);
    }

    case 'openai': {
      const openai = createOpenAI({
        apiKey: process.env.OPENAI_API_KEY,
      });
      return openai(profile.model);
    }

    case 'gemini': {
      // Gemini's OpenAI-compatible endpoint implements /chat/completions (not OpenAI's /responses API)
      const gemini = createOpenAI({
        baseURL: profile.baseURL,
        apiKey: profile.apiKey,
      });
      return gemini.chat(profile.model);
    }

    default:
      throw new Error(`Unsupported LLM_PROVIDER: ${provider}`);
  }
}
