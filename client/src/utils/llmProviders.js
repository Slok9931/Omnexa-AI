import { AGENTS } from "./agents";

/**
 * Bring-your-own-key catalogue and the pure logic behind the Models settings.
 * `models` are only suggestions: "Test key" loads the account's live list, and
 * any model id the provider accepts can be typed.
 */
export const PROVIDERS = [
  { id: "openai", label: "OpenAI", placeholder: "sk-...", keysUrl: "https://platform.openai.com/api-keys", models: ["gpt-5.5"] },
  { id: "anthropic", label: "Anthropic", placeholder: "sk-ant-...", keysUrl: "https://console.anthropic.com/settings/keys", models: ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5"] },
  { id: "google", label: "Google Gemini", placeholder: "AIza...", keysUrl: "https://aistudio.google.com/app/apikey", models: ["gemini-2.5-pro", "gemini-2.5-flash"] },
  { id: "openrouter", label: "OpenRouter", placeholder: "sk-or-...", keysUrl: "https://openrouter.ai/keys", models: ["openai/gpt-5.5", "deepseek/deepseek-chat"] },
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

/** Mirrors shared/llm.js on the server: which providers can make a file themselves. */
export const NATIVE_FILE_PROVIDERS = {
  image: ["openai", "google", "openrouter"],
  pdf: ["anthropic", "openai"],
  ppt: ["anthropic", "openai"],
};
export const supportsNativeFile = (slot, providerId) => Boolean(NATIVE_FILE_PROVIDERS[slot]?.includes(providerId));

/** The Image agent has no fallback (it would be a free service drawing for a paying user), so only providers that can draw are offered. */
export const providersForSlot = (slot, providers = PROVIDERS) => (slot === "image" ? providers.filter((p) => supportsNativeFile("image", p.id)) : providers);

/** One line under a chosen model saying what it will do for that agent. */
export const describeSlotChoice = (slot, providerId) => {
  const provider = getProvider(providerId)?.label ?? providerId;
  if (slot === "image") return `${provider} draws the image itself. Pick an image model.`;
  if (slot === "pdf" || slot === "ppt") {
    const kind = slot === "pdf" ? "PDF" : "presentation";
    return supportsNativeFile(slot, providerId)
      ? `${provider} creates the ${kind} file itself.`
      : `${provider} can't build files itself: it writes the whole ${kind} and Omnexa lays it out.`;
  }
  if (slot === "auto") return `${provider} plans the request and decides which agents work on it.`;
  return `${provider} does this agent's whole task.`;
};

const connectedChoice = (settings, slot) => {
  const choice = settings?.models?.[slot];
  return choice && settings.keys?.[choice.provider]?.connected ? choice : null;
};
const nameOf = (choice) => `${choice.model} (${getProvider(choice.provider)?.label ?? choice.provider})`;

/**
 * What will answer the request, for the line under the chat box. It follows the rule the server applies:
 * a specific agent runs entirely on its own model; Auto is planned by the Auto model and each step then runs
 * on the model chosen for that agent (an agent left on Default uses the Auto model).
 */
export const describeActiveModel = (settings, agentId) => {
  if (!settings?.enabled) return null;
  if (agentId !== "auto") {
    const own = connectedChoice(settings, agentId);
    return own ? `Using your ${nameOf(own)} for this agent.` : null;
  }
  const lead = connectedChoice(settings, "auto");
  const own = AGENTS.filter(({ id }) => id !== "auto" && connectedChoice(settings, id)).length;
  if (lead && own) return `Auto is planned by your ${nameOf(lead)}; ${own} agent${own === 1 ? " uses" : "s use"} their own model.`;
  if (lead) return `Auto runs every step on your ${nameOf(lead)}.`;
  if (own) return `Auto plans with Omnexa's free model; ${own} agent${own === 1 ? " uses" : "s use"} your own model.`;
  return null;
};

/**
 * Suggestions for a model field: what "Test key" found first, then the built-in list, without repeats.
 * `tested` is `{ models, imageModels }`. The Image agent only offers image models, and none are built in
 * because image model names change quickly: Test lists the ones the account really has.
 */
export const modelSuggestions = (providerId, tested = {}, slot) => {
  const found = Array.isArray(tested) ? { models: tested } : tested;
  if (slot === "image") return [...new Set(found.imageModels ?? [])];
  return [...new Set([...(found.models ?? []), ...(getProvider(providerId)?.models ?? [])])];
};

/** After a key is removed the server drops the models that used it; mirror that in the unsaved editor rows. */
export const reconcileDraft = (draft, keys = {}) =>
  Object.fromEntries(
    Object.entries(draft).map(([slot, row]) => [slot, row.provider && !keys[row.provider]?.connected ? { ...EMPTY_CHOICE } : row]),
  );
