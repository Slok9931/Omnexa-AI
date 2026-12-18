import api from "../utils/axios";

/** Connected providers (a hint, never the key) and the model chosen for each agent. */
export const getLlmSettings = async () => (await api.get("/preferences/llm")).data;

/** `{ keys: { openai: "sk-..." | null }, models: { chat: { provider, model } | null } }`; null removes. */
export const updateLlmSettings = async (changes) => (await api.put("/preferences/llm", changes)).data;

/** Checks a key and lists its models. Without `apiKey` the saved key is checked. */
export const testLlmKey = async (provider, apiKey) =>
  (await api.post("/preferences/llm/test", apiKey ? { provider, apiKey } : { provider })).data;
