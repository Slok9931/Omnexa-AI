import { describe, expect, it } from "vitest";
import { createStore } from "../redux/store";
import { setLlmSettings } from "../redux/llmSlice";
import { clearUser } from "../redux/userSlice";
import { AGENTS } from "../utils/agents";
import {
  MODEL_ID_PATTERN, PROVIDERS, buildModelChanges, describeActiveModel, draftFromSaved, getProvider, isValidModelId, modelSuggestions, reconcileDraft,
} from "../utils/llmProviders";
// The server is the source of truth for these; the client must not drift from it.
import { LLM_PROVIDERS, LLM_SLOTS, MODEL_ID_PATTERN as SERVER_MODEL_ID_PATTERN } from "../../../server/shared/llm.js";

const ANTHROPIC = { provider: "anthropic", model: "claude-sonnet-5-5" };
const OPENAI = { provider: "openai", model: "gpt-4o" };
const keys = (...ids) => Object.fromEntries(ids.map((id) => [id, { connected: true, hint: "…1234" }]));

describe("stays in step with the server", () => {
  it("offers exactly the providers the server accepts", () => {
    expect(PROVIDERS.map((p) => p.id).sort()).toEqual([...LLM_PROVIDERS].sort());
  });

  it("has a model row for every slot the server accepts, Auto included", () => {
    expect(AGENTS.map((a) => a.id).sort()).toEqual([...LLM_SLOTS].sort());
    expect(Object.keys(draftFromSaved()).sort()).toEqual([...LLM_SLOTS].sort());
  });

  it("validates model ids with the same rule as the server", () => {
    expect(MODEL_ID_PATTERN.source).toBe(SERVER_MODEL_ID_PATTERN.source);
  });
});

describe("isValidModelId", () => {
  it("accepts real model ids", () => {
    for (const id of ["gpt-4o", "claude-sonnet-5-5", "gemini-2.5-flash", "anthropic/claude-3.5-sonnet:beta", "o3-mini"]) {
      expect(isValidModelId(id), id).toBe(true);
    }
  });
  it("rejects URLs, paths, blanks and spaces", () => {
    for (const id of ["", " ", "gpt 4", "http://evil.test/x", "a/../b", "a//b", "-x", undefined, "a".repeat(101)]) {
      expect(isValidModelId(id), String(id)).toBe(false);
    }
  });
});

describe("buildModelChanges", () => {
  it("reports nothing when the editor matches what is saved", () => {
    const saved = { chat: OPENAI };
    expect(buildModelChanges(saved, draftFromSaved(saved))).toEqual({ changes: {}, invalid: [] });
  });

  it("sets a new choice, trimming the model id", () => {
    const draft = { ...draftFromSaved(), auto: { provider: "anthropic", model: "  claude-sonnet-5-5  " } };
    expect(buildModelChanges({}, draft).changes).toEqual({ auto: ANTHROPIC });
  });

  it("changes a provider or a model, and only the rows that differ", () => {
    const saved = { chat: OPENAI, pdf: ANTHROPIC };
    const draft = draftFromSaved(saved);
    draft.chat = { provider: "openai", model: "gpt-4o-mini" };
    expect(buildModelChanges(saved, draft).changes).toEqual({ chat: { provider: "openai", model: "gpt-4o-mini" } });
  });

  it("clears a slot with null when it goes back to Default", () => {
    const saved = { chat: OPENAI };
    const draft = draftFromSaved(saved);
    draft.chat = { provider: "", model: "" };
    expect(buildModelChanges(saved, draft).changes).toEqual({ chat: null });
  });

  it("never sends a clear for a slot that was already on Default", () => {
    expect(buildModelChanges({}, draftFromSaved()).changes).toEqual({});
  });

  it("flags a row that names a provider but has no usable model", () => {
    const draft = { ...draftFromSaved(), coding: { provider: "openai", model: "  " }, pdf: { provider: "openai", model: "http://x.y" } };
    const result = buildModelChanges({}, draft);
    expect(result.invalid.sort()).toEqual(["coding", "pdf"]);
    expect(result.changes).toEqual({});
  });
});

describe("describeActiveModel", () => {
  const settings = { enabled: true, keys: keys("anthropic", "openai"), models: { auto: ANTHROPIC, chat: OPENAI } };

  it("follows the selected agent, the same rule the server uses", () => {
    expect(describeActiveModel(settings, "auto")).toEqual({ provider: "Anthropic", model: "claude-sonnet-5-5" });
    expect(describeActiveModel(settings, "chat")).toEqual({ provider: "OpenAI", model: "gpt-4o" });
    expect(describeActiveModel(settings, "coding")).toBeNull();
  });

  it("says nothing when the feature is off, not loaded, or the key is gone", () => {
    expect(describeActiveModel({ ...settings, enabled: false }, "auto")).toBeNull();
    expect(describeActiveModel(undefined, "auto")).toBeNull();
    expect(describeActiveModel({ ...settings, keys: {} }, "auto")).toBeNull();
    expect(describeActiveModel({ ...settings, keys: { anthropic: { connected: false, unreadable: true } } }, "auto")).toBeNull();
  });
});

describe("editor helpers", () => {
  it("rows that used a removed key go back to Default; others are left alone", () => {
    const draft = { ...draftFromSaved(), chat: OPENAI, pdf: ANTHROPIC };
    const next = reconcileDraft(draft, keys("anthropic"));
    expect(next.chat).toEqual({ provider: "", model: "" });
    expect(next.pdf).toEqual(ANTHROPIC);
    expect(next.auto).toEqual({ provider: "", model: "" });
  });

  it("suggests what the live test found first, then the built-ins, once each", () => {
    const list = modelSuggestions("openai", ["gpt-4o", "o3-mini"]);
    expect(list[0]).toBe("gpt-4o");
    expect(list).toContain("o3-mini");
    expect(list).toContain("gpt-4o-mini");
    expect(new Set(list).size).toBe(list.length);
    expect(modelSuggestions("nope")).toEqual([]);
    expect(getProvider("google").label).toBe("Google Gemini");
  });
});

describe("llmSlice", () => {
  it("starts unloaded, with the feature assumed on until the server says otherwise", () => {
    expect(createStore().getState().llm).toEqual({ loaded: false, enabled: true, keys: {}, models: {} });
  });

  it("stores hints and choices", () => {
    const store = createStore();
    store.dispatch(setLlmSettings({ enabled: true, keys: keys("openai"), models: { chat: OPENAI } }));
    expect(store.getState().llm).toMatchObject({ loaded: true, enabled: true, models: { chat: OPENAI } });
  });

  it("records a server that has the feature switched off", () => {
    const store = createStore();
    store.dispatch(setLlmSettings({ enabled: false, keys: {}, models: {} }));
    expect(store.getState().llm.enabled).toBe(false);
  });

  it("is wiped on sign-out so the next person never sees these choices", () => {
    const store = createStore();
    store.dispatch(setLlmSettings({ enabled: true, keys: keys("openai"), models: { chat: OPENAI } }));
    store.dispatch(clearUser());
    expect(store.getState().llm).toEqual({ loaded: false, enabled: true, keys: {}, models: {} });
  });
});
