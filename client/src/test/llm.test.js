import { describe, expect, it } from "vitest";
import { createStore } from "../redux/store";
import { setLlmSettings } from "../redux/llmSlice";
import { clearUser } from "../redux/userSlice";
import { AGENTS } from "../utils/agents";
import {
  MODEL_ID_PATTERN, NATIVE_FILE_PROVIDERS, PROVIDERS, buildModelChanges, describeActiveModel, describeSlotChoice, draftFromSaved, getProvider, isValidModelId, modelSuggestions, providersForSlot, reconcileDraft, supportsNativeFile,
} from "../utils/llmProviders";
// The server is the source of truth for these; the client must not drift from it.
import { LLM_PROVIDERS, LLM_SLOTS, MODEL_ID_PATTERN as SERVER_MODEL_ID_PATTERN, NATIVE_FILE_PROVIDERS as SERVER_NATIVE } from "../../../server/shared/llm.js";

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

  it("knows which providers can create files exactly as the server does", () => {
    expect(NATIVE_FILE_PROVIDERS).toEqual(SERVER_NATIVE);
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

describe("describeActiveModel (the line under the chat box)", () => {
  const settings = (models) => ({ enabled: true, keys: keys("anthropic", "openai", "google"), models });

  it("a specific agent runs entirely on its own model, whatever Auto holds", () => {
    const s = settings({ auto: ANTHROPIC, chat: OPENAI });
    expect(describeActiveModel(s, "chat")).toBe("Using your gpt-4o (OpenAI) for this agent.");
    expect(describeActiveModel(s, "coding")).toBeNull();
  });

  it("Auto with only an Auto model runs every step on it", () => {
    expect(describeActiveModel(settings({ auto: ANTHROPIC }), "auto")).toBe("Auto runs every step on your claude-sonnet-5-5 (Anthropic).");
  });

  it("Auto with agent models says who plans and how many agents use their own model", () => {
    const one = describeActiveModel(settings({ auto: ANTHROPIC, chat: OPENAI }), "auto");
    expect(one).toBe("Auto is planned by your claude-sonnet-5-5 (Anthropic); 1 agent uses their own model.");
    const two = describeActiveModel(settings({ auto: ANTHROPIC, chat: OPENAI, pdf: ANTHROPIC }), "auto");
    expect(two).toContain("2 agents use their own model");
  });

  it("Auto without an Auto model plans with the free model but still honours agent models", () => {
    expect(describeActiveModel(settings({ coding: ANTHROPIC }), "auto")).toBe("Auto plans with Omnexa's free model; 1 agent uses your own model.");
  });

  it("says nothing when the feature is off, not loaded, or the key is gone", () => {
    expect(describeActiveModel({ ...settings({ auto: ANTHROPIC }), enabled: false }, "auto")).toBeNull();
    expect(describeActiveModel(undefined, "auto")).toBeNull();
    expect(describeActiveModel(settings({}), "auto")).toBeNull();
    expect(describeActiveModel({ ...settings({ auto: ANTHROPIC }), keys: {} }, "auto")).toBeNull();
    expect(describeActiveModel({ ...settings({ auto: ANTHROPIC }), keys: { anthropic: { connected: false, unreadable: true } } }, "auto")).toBeNull();
  });
});

describe("file-creating agents", () => {
  it("only offers the Image agent providers that can draw", () => {
    expect(providersForSlot("image").map((p) => p.id).sort()).toEqual(["google", "openai", "openrouter"]);
    expect(providersForSlot("chat")).toHaveLength(4);
    expect(providersForSlot("pdf")).toHaveLength(4);
    expect(providersForSlot("image", PROVIDERS.filter((p) => p.id === "anthropic"))).toEqual([]);
  });

  it("knows who can build a PDF or presentation itself", () => {
    expect(supportsNativeFile("pdf", "anthropic")).toBe(true);
    expect(supportsNativeFile("ppt", "openai")).toBe(true);
    expect(supportsNativeFile("pdf", "google")).toBe(false);
    expect(supportsNativeFile("image", "anthropic")).toBe(false);
    expect(supportsNativeFile("chat", "openai")).toBe(false);
  });

  it("tells the user what their choice will do", () => {
    expect(describeSlotChoice("pdf", "anthropic")).toBe("Anthropic creates the PDF file itself.");
    expect(describeSlotChoice("ppt", "openai")).toBe("OpenAI creates the presentation file itself.");
    expect(describeSlotChoice("pdf", "google")).toContain("writes the whole PDF and Omnexa lays it out");
    expect(describeSlotChoice("image", "google")).toContain("draws the image itself");
    expect(describeSlotChoice("auto", "anthropic")).toContain("plans the request");
    expect(describeSlotChoice("coding", "openai")).toBe("OpenAI does this agent's whole task.");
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
    const list = modelSuggestions("openai", { models: ["gpt-5.5", "o3-mini"] });
    expect(list[0]).toBe("gpt-5.5");
    expect(list).toContain("o3-mini");
    expect(new Set(list).size).toBe(list.length);
    expect(modelSuggestions("openai", ["x-1"])).toContain("x-1");
    expect(modelSuggestions("nope")).toEqual([]);
    expect(getProvider("google").label).toBe("Google Gemini");
  });

  it("the Image agent is only offered image models the account really has", () => {
    const tested = { models: ["gpt-5.5"], imageModels: ["gpt-image-2.5"] };
    expect(modelSuggestions("openai", tested, "image")).toEqual(["gpt-image-2.5"]);
    expect(modelSuggestions("openai", {}, "image")).toEqual([]);
    expect(modelSuggestions("openai", tested, "chat")).toContain("gpt-5.5");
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
