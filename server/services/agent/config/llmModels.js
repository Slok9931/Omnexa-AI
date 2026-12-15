import { ChatGroq } from '@langchain/groq';
import { ChatOpenRouter } from '@langchain/openrouter';
import { ChatOpenAI } from '@langchain/openai';
import { ChatAnthropic } from '@langchain/anthropic';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { AppError } from '../../../shared/errors.js';
import { PROVIDER_LABELS } from '../../../shared/llm.js';
import { usageCallback } from '../utils/usage.js';

/**
 * Model registry. Clients are built on first use (so the service boots, and
 * tests run, without every API key) and cached afterwards.
 *
 * Roles:
 *   chat/pdf/ppt/image/diagram -> main Groq model
 *   router/title/intent        -> fast model (defaults to the main one)
 *   coding                     -> OpenRouter coding model
 *
 * Bring your own key: when the turn carries a user model (`config.configurable.llm`,
 * chosen once per turn from the user's settings), EVERY role resolves to that one
 * model. The free models above are not consulted at all, and user models are built
 * per call and never cached, so one user's key can never serve another's request.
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

const BACKGROUND_ROLES = new Set(['router', 'intent', 'title']);
const BACKGROUND_MAX_TOKENS = 2_048;
const ANSWER_MAX_TOKENS = 8_192;
const isOpenAIReasoningModel = (model) => /^(o\d|gpt-5)/i.test(model);
const wantsLowTemperature = (role) => BACKGROUND_ROLES.has(role) || role === 'coding';

const PROVIDERS = {
  openai: ({ model, apiKey, role }) =>
    new ChatOpenAI({
      model,
      apiKey,
      maxRetries: 2,
      callbacks,
      ...(wantsLowTemperature(role) && !isOpenAIReasoningModel(model) && { temperature: 0 }),
    }),
  anthropic: ({ model, apiKey, role }) =>
    new ChatAnthropic({
      model,
      apiKey,
      maxRetries: 2,
      maxTokens: BACKGROUND_ROLES.has(role) ? BACKGROUND_MAX_TOKENS : ANSWER_MAX_TOKENS,
      callbacks,
      ...(wantsLowTemperature(role) && { temperature: 0 }),
    }),
  google: ({ model, apiKey, role }) =>
    new ChatGoogleGenerativeAI({
      model,
      apiKey,
      maxRetries: 2,
      callbacks,
      ...(wantsLowTemperature(role) && { temperature: 0 }),
    }),
  openrouter: ({ model, apiKey, role }) =>
    new ChatOpenRouter({
      model,
      apiKey,
      maxTokens: BACKGROUND_ROLES.has(role) ? BACKGROUND_MAX_TOKENS : ANSWER_MAX_TOKENS,
      callbacks,
      ...(wantsLowTemperature(role) && { temperature: 0 }),
    }),
};

let userModelFactory = null;

export const buildUserModel = (llm, role) => {
  if (userModelFactory) return userModelFactory(llm, role);
  const build = PROVIDERS[llm.provider];
  if (!build)
    throw new AppError(422, 'That model provider is not supported.', {
      code: 'PROVIDER_UNSUPPORTED',
    });
  return build({ model: llm.model, apiKey: llm.apiKey, role });
};

export const selectUserLlm = (settings, slot) => {
  const choice = settings?.models?.[slot];
  if (!choice) return null;
  const apiKey = settings.keys?.[choice.provider];
  if (!apiKey)
    throw new AppError(
      422,
      `Add your ${PROVIDER_LABELS[choice.provider] ?? choice.provider} API key in Settings > Models to use ${choice.model}.`,
      { code: 'PROVIDER_KEY_MISSING' },
    );
  const llm = { provider: choice.provider, model: choice.model };
  Object.defineProperty(llm, 'apiKey', { value: apiKey, enumerable: false });
  return Object.freeze(llm);
};

export const getModel = async (role, config) => {
  if (overrides.has(role)) return overrides.get(role);
  if (overrides.has('*')) return overrides.get('*');
  const userLlm = config?.configurable?.llm;
  if (userLlm) return buildUserModel(userLlm, role);
  const kind = KIND_BY_ROLE[role] ?? 'main';
  if (!cache.has(kind)) cache.set(kind, builders[kind]());
  return cache.get(kind);
};

/** Test seam: replace the model for a role (or every role with "*"). Pass null to clear. */
export const overrideModel = (role, model) =>
  model ? overrides.set(role, model) : overrides.delete(role);
export const clearModelOverrides = () => overrides.clear();

/** Test seam: replace how user models are built, `(llm, role) => model`. Pass null to restore. */
export const setUserModelFactory = (factory) => {
  userModelFactory = factory;
};

/** Test seam: the free models built so far. A BYOK turn must leave this empty. */
export const freeModelsBuilt = () => [...cache.keys()];
export const clearModelCache = () => cache.clear();
