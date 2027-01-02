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
        apiKey: profile.apiKey,
      });
      return ollama(profile.model);
    }

    case 'lmstudio': {
      // LM Studio provides an OpenAI-compatible endpoint at /v1
      const lmstudio = createOpenAI({
        baseURL: profile.baseURL,
        apiKey: profile.apiKey,
      });
      return lmstudio(profile.model);
    }

    case 'openai': {
      const openai = createOpenAI({
        apiKey: profile.apiKey,
        ...(profile.baseURL ? { baseURL: profile.baseURL } : {}),
      });
      return openai(profile.model);
    }

    case 'gemini':
    case 'grok':
    case 'xai':
    case 'openai_compatible': {
      // OpenAI-compatible endpoints implement /chat/completions (not OpenAI's /responses API)
      const client = createOpenAI({
        baseURL: profile.baseURL,
        apiKey: profile.apiKey,
      });
      return client.chat(profile.model);
    }

    default:
      throw new Error(`Unsupported AI_PROVIDER for streaming chat: ${provider}`);
  }
}
