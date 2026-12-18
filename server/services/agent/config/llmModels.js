import { ChatGroq } from '@langchain/groq';
import { ChatOpenRouter } from '@langchain/openrouter';
import { ChatOpenAI } from '@langchain/openai';
import { ChatAnthropic } from '@langchain/anthropic';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { AppError } from '../../../shared/errors.js';
import { AGENT_IDS } from '../../../shared/agents.js';
import { MUST_BE_NATIVE, PROVIDER_LABELS, supportsNativeFile } from '../../../shared/llm.js';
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
 * Bring your own key. A turn may carry the user's own models (`config.configurable.llm`,
 * chosen once per turn from their settings). Which one answers a given call depends on WHO
 * is working:
 *
 *   - a specific agent picked in the chat box: that agent's model does everything in the
 *     turn (intent, research, summaries, the agent itself, the title)
 *   - Auto: the Auto model orchestrates (planning, conversation context, the title), and
 *     each step then runs on the model the user chose for THAT agent; an agent they left on
 *     Default inherits the Auto model
 *
 * The agent whose step is running travels as `config.configurable.agent`. When nothing
 * applies, the free models above run exactly as before. User models are built per call and
 * never cached, so one user's key can never serve another's request.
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

// ---------------------------------------------------------------------------
// Bring your own key
// ---------------------------------------------------------------------------

/** Short helper calls: they want determinism and a small answer. */
const BACKGROUND_ROLES = new Set(['router', 'intent', 'title']);
const BACKGROUND_MAX_TOKENS = 2_048;
const ANSWER_MAX_TOKENS = 8_192;

/** OpenAI reasoning models reject a custom temperature and count thinking inside max tokens. */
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
      callbacks,
      // Anthropic requires an explicit output cap.
      maxTokens: BACKGROUND_ROLES.has(role) ? BACKGROUND_MAX_TOKENS : ANSWER_MAX_TOKENS,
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
      callbacks,
      // OpenRouter reserves credit for the maximum output, so an explicit cap avoids spurious "insufficient credits".
      maxTokens: BACKGROUND_ROLES.has(role) ? BACKGROUND_MAX_TOKENS : ANSWER_MAX_TOKENS,
      ...(wantsLowTemperature(role) && { temperature: 0 }),
    }),
};

let userModelFactory = null;

/** Builds the user's model for one role. Always a fresh client; never cached. */
export const buildUserModel = (llm, role) => {
  if (userModelFactory) return userModelFactory(llm, role);
  const build = PROVIDERS[llm.provider];
  if (!build) {
    throw new AppError(422, 'That model provider is not supported.', {
      code: 'PROVIDER_UNSUPPORTED',
    });
  }
  return build({ model: llm.model, apiKey: llm.apiKey, role });
};

/** One model choice with its key. Throws when the key is missing: never a silent free-model fallback. */
const toChoice = (choice, settings) => {
  const apiKey = settings.keys?.[choice.provider];
  if (!apiKey) {
    throw new AppError(
      422,
      `Add your ${PROVIDER_LABELS[choice.provider] ?? choice.provider} API key in Settings > Models to use ${choice.model}.`,
      { code: 'PROVIDER_KEY_MISSING' },
    );
  }
  const llm = { provider: choice.provider, model: choice.model };
  // Not enumerable: logging, JSON.stringify and object spreads can never carry the key.
  Object.defineProperty(llm, 'apiKey', { value: apiKey, enumerable: false });
  return Object.freeze(llm);
};

/**
 * Turns the user's saved settings into the plan for one turn, or null when the free
 * models should run. `mode` is the agent chosen in the chat box.
 *
 *   specific agent X -> { mode: X, lead: X's model, agents: { X } }
 *   Auto             -> { mode: 'auto', lead: the Auto model (or null),
 *                         agents: every agent the user gave its own model }
 *
 * `lead` runs everything that is not one agent's own work (planning, conversation
 * context, the title). `agents` hold the models used while that agent's step runs.
 */
export const selectUserLlm = (settings, mode) => {
  const saved = settings?.models ?? {};
  const pick = (slot) => (saved[slot] ? toChoice(saved[slot], settings) : null);

  if (mode !== 'auto') {
    const own = pick(mode);
    return own ? Object.freeze({ mode, lead: own, agents: Object.freeze({ [mode]: own }) }) : null;
  }
  const agents = {};
  for (const id of AGENT_IDS) {
    const own = pick(id);
    if (own) agents[id] = own;
  }
  const lead = pick('auto');
  if (!lead && !Object.keys(agents).length) return null;
  return Object.freeze({ mode: 'auto', lead, agents: Object.freeze(agents) });
};

/** The model for work done by `agent` (undefined: orchestration): its own, else the lead, else none (free). */
export const choiceFor = (plan, agent) => plan?.agents?.[agent] ?? plan?.lead ?? null;

/** The model the user chose for this very agent, or null. */
export const ownChoice = (plan, agent) => plan?.agents?.[agent] ?? null;

/** Marks `config` with the agent whose step is running, so its calls use that agent's model. */
export const withAgent = (config, agent) => ({
  ...config,
  configurable: { ...config?.configurable, agent },
});

/**
 * Whether `agent` should make its file itself with the user's model (an image, or a PDF/PPT
 * built in the provider's sandbox). Needs the user to have chosen a model for this agent
 * specifically; otherwise the platform's own pipeline runs, with whichever model applies.
 */
export const nativeChoice = (config, agent) => {
  const own = ownChoice(config?.configurable?.llm, agent);
  if (!own) return null;
  if (supportsNativeFile(agent, own.provider)) return own;
  if (MUST_BE_NATIVE.has(agent)) {
    throw new AppError(
      422,
      `${PROVIDER_LABELS[own.provider] ?? own.provider} cannot create images. Pick an OpenAI, Google Gemini or OpenRouter image model for the ${agent} agent in Settings > Models.`,
      { code: 'PROVIDER_CANNOT_CREATE' },
    );
  }
  return null;
};

export const getModel = async (role, config) => {
  if (overrides.has(role)) return overrides.get(role);
  if (overrides.has('*')) return overrides.get('*');

  const plan = config?.configurable?.llm;
  const userChoice = plan && choiceFor(plan, config.configurable.agent);
  if (userChoice) return buildUserModel(userChoice, role);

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
