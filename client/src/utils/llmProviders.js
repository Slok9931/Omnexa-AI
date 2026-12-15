import { AGENTS } from "./agents";

/**
 * Bring-your-own-key catalogue and the pure logic behind the Models settings.
 * `models` are only suggestions: "Test key" loads the account's live list, and
 * any model id the provider accepts can be typed.
 */
export const PROVIDERS = [
  { id: "openai", label: "OpenAI", placeholder: "sk-...", keysUrl: "https://platform.openai.com/api-keys", models: ["gpt-4o", "gpt-4o-mini"] },
  { id: "anthropic", label: "Anthropic", placeholder: "sk-ant-...", keysUrl: "https://console.anthropic.com/settings/keys", models: ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5"] },
  { id: "google", label: "Google Gemini", placeholder: "AIza...", keysUrl: "https://aistudio.google.com/app/apikey", models: ["gemini-2.5-pro", "gemini-2.5-flash"] },
  { id: "openrouter", label: "OpenRouter", placeholder: "sk-or-...", keysUrl: "https://openrouter.ai/keys", models: ["openai/gpt-4o", "google/gemini-2.5-flash", "deepseek/deepseek-chat"] },
];

export const getProvider = (id) => PROVIDERS.find((provider) => provider.id === id);

/** Mirrors the server's rule (shared/llm.js): no URLs, no path tricks. */
export const MODEL_ID_PATTERN = /^(?!.*(?:\.\.|\/\/|:\/))[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,99}$/;
export const isValidModelId = (id) => MODEL_ID_PATTERN.test(id ?? "");

export const EMPTY_CHOICE = Object.freeze({ provider: "", model: "" });

/** One editable row per agent (and Auto): the saved choice, or "default". */
export const draftFromSaved = (saved = {}) =>
  Object.fromEntries(AGENTS.map(({ id }) => [id, saved[id] ? { provider: saved[id].provider, model: saved[id].model } : { ...EMPTY_CHOICE }]));

/**
 * Compares the editor with what is saved. `changes` is the body for the API
 * (`null` clears a slot); `invalid` lists rows that name a provider but have no usable model id.
 */
export const buildModelChanges = (saved = {}, draft = {}) => {
  const changes = {};
  const invalid = [];
  for (const { id } of AGENTS) {
    const row = draft[id] ?? EMPTY_CHOICE;
    const current = saved[id];
    if (!row.provider) {
      if (current) changes[id] = null;
      continue;
    }
    const model = row.model.trim();
    if (!isValidModelId(model)) {
      invalid.push(id);
      continue;
    }
    if (!current || current.provider !== row.provider || current.model !== model) {
      changes[id] = { provider: row.provider, model };
    }
  }
  return { changes, invalid };
};

/**
 * Which user model will answer when `agentId` is selected. It is the same rule the
 * server applies: the slot is the selected agent (Auto has its own), one model for the whole request.
 */
export const describeActiveModel = (settings, agentId) => {
  if (!settings?.enabled) return null;
  const choice = settings.models?.[agentId];
  if (!choice || !settings.keys?.[choice.provider]?.connected) return null;
  return { provider: getProvider(choice.provider)?.label ?? choice.provider, model: choice.model };
};

/** Suggestions for a model field: what "Test key" found first, then the built-in list, without repeats. */
export const modelSuggestions = (providerId, tested = []) => [...new Set([...tested, ...(getProvider(providerId)?.models ?? [])])];

/** After a key is removed the server drops the models that used it; mirror that in the unsaved editor rows. */
export const reconcileDraft = (draft, keys = {}) =>
  Object.fromEntries(
    Object.entries(draft).map(([slot, row]) => [slot, row.provider && !keys[row.provider]?.connected ? { ...EMPTY_CHOICE } : row]),
  );
