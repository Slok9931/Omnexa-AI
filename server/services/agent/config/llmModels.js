import { ChatGroq } from '@langchain/groq';
import { ChatOpenRouter } from '@langchain/openrouter';
import { usageCallback } from '../utils/usage.js';

/**
 * Model registry. Clients are built on first use (so the service boots, and
 * tests run, without every API key) and cached afterwards.
 *
 * Roles:
 *   chat/pdf/ppt/image/diagram -> main Groq model
 *   router/title/intent        -> fast model (defaults to the main one)
 *   coding                     -> OpenRouter coding model
 */
const cache = new Map();
const overrides = new Map();

/** Optional ceiling on one reply, in tokens. Unset means the provider's own limit. */
const replyCap = () => Number(process.env.MAIN_MAX_TOKENS) || undefined;
/** Every model reports its token use to the turn that is running (see utils/usage.js). */
const callbacks = [usageCallback];

const builders = {
  main: () =>
    new ChatGroq({
      model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
      maxTokens: replyCap(),
      callbacks,
    }),
  fast: () =>
    new ChatGroq({
      model: process.env.GROQ_FAST_MODEL || process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
      temperature: 0,
      callbacks,
    }),
  // Grades answers. Set GROQ_JUDGE_MODEL to a different model than the one being graded.
  judge: () =>
    new ChatGroq({
      model: process.env.GROQ_JUDGE_MODEL || process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
      temperature: 0,
      callbacks,
    }),
  coding: () =>
    new ChatOpenRouter({
      model: process.env.CODING_MODEL || 'deepseek/deepseek-chat',
      temperature: 0,
      maxTokens: Number(process.env.CODING_MAX_TOKENS) || 6000,
      callbacks,
    }),
};

const KIND_BY_ROLE = {
  router: 'fast',
  title: 'fast',
  intent: 'fast',
  judge: 'judge',
  coding: 'coding',
};

export const getModel = async (role) => {
  if (overrides.has(role)) return overrides.get(role);
  if (overrides.has('*')) return overrides.get('*');
  const kind = KIND_BY_ROLE[role] ?? 'main';
  if (!cache.has(kind)) cache.set(kind, builders[kind]());
  return cache.get(kind);
};

/** Test seam: replace the model for a role (or every role with "*"). Pass null to clear. */
export const overrideModel = (role, model) =>
  model ? overrides.set(role, model) : overrides.delete(role);
export const clearModelOverrides = () => overrides.clear();
