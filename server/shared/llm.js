import { AGENT_CHOICES } from './agents.js';

/**
 * Bring-your-own-key (BYOK) vocabulary shared by the auth service (which stores
 * the settings) and the agent service (which uses them).
 *
 * A user can attach one API key per provider and pick one model per "slot".
 * A slot is the agent chosen in the chat box: `auto` or one of the agents.
 * When a slot has a model, that model answers the WHOLE turn (routing,
 * research, summaries, the answer itself): nothing falls back to the free models.
 */
export const LLM_PROVIDERS = ['openai', 'anthropic', 'google', 'openrouter'];
export const LLM_SLOTS = AGENT_CHOICES;

export const PROVIDER_LABELS = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google Gemini',
  openrouter: 'OpenRouter',
};

/**
 * Model ids look like `gpt-4o`, `claude-sonnet-5-5`, `anthropic/claude-3.5-sonnet:beta`.
 * Some providers put the id in a URL path, so anything shaped like a URL or a path
 * traversal (`://`, `//`, `..`) is refused.
 */
export const MODEL_ID_PATTERN = /^(?!.*(?:\.\.|\/\/|:\/))[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,99}$/;
export const API_KEY_MIN_LENGTH = 8;
export const API_KEY_MAX_LENGTH = 400;
