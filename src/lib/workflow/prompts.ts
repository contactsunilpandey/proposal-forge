import { ChatPromptTemplate, PromptTemplate } from "@langchain/core/prompts";
import promptData from "./prompts/proposalPrompts.json";

export type PromptKey = keyof typeof promptData;

/**
 * Returns a basic PromptTemplate constructed from the JSON template.
 */
export function getPromptTemplate(key: PromptKey): PromptTemplate {
  const templateString = promptData[key];
  if (!templateString) {
    throw new Error(`Prompt key '${key}' not found in proposalPrompts.json`);
  }
  return PromptTemplate.fromTemplate(templateString);
}

/**
 * Returns a ChatPromptTemplate with a system prompt loaded from JSON.
 */
export function getChatPromptTemplate(key: PromptKey): ChatPromptTemplate {
  const templateString = promptData[key];
  if (!templateString) {
    throw new Error(`Prompt key '${key}' not found in proposalPrompts.json`);
  }
  return ChatPromptTemplate.fromMessages([
    ["system", templateString],
    ["human", "{input}"]
  ]);
}