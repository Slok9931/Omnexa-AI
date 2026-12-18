import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { Provider } from "react-redux";
import { createStore } from "../redux/store";
import { setLlmSettings } from "../redux/llmSlice";
import { setUser } from "../redux/userSlice";
import ModelsSettings from "../components/ModelsSettings";
import SettingsModal from "../components/SettingsModal";

const render = (ui, settings) => {
  const store = createStore();
  store.dispatch(setUser({ _id: "u1", email: "ada@example.dev" }));
  if (settings) store.dispatch(setLlmSettings(settings));
  return renderToString(<Provider store={store}>{ui}</Provider>);
};

const connected = (hint) => ({ connected: true, hint });

describe("Models settings screen", () => {
  it("shows a loading state until the server has answered", () => {
    expect(render(<ModelsSettings />)).toContain("Loading");
  });

  it("explains itself when the server has the feature switched off", () => {
    const html = render(<ModelsSettings />, { enabled: false, keys: {}, models: {} });
    expect(html).toContain("not enabled on this server");
    expect(html).not.toContain("Your API keys");
    expect(html).not.toContain("<input");
  });

  it("lists every provider, with a hint for connected keys but never a key", () => {
    const html = render(<ModelsSettings />, { enabled: true, keys: { openai: connected("…9876") }, models: {} });
    for (const name of ["OpenAI", "Anthropic", "Google Gemini", "OpenRouter"]) expect(html).toContain(name);
    expect(html).toContain("Connected …9876");
    expect(html).toContain("Not connected");
    const fields = [...html.matchAll(/<input type="password"[^>]*>/g)].map((match) => match[0]);
    expect(fields).toHaveLength(4);
    for (const field of fields) expect(field).toContain('value=""');
  });

  it("offers a model row for Auto and every agent, defaulting to the free models", () => {
    const html = render(<ModelsSettings />, { enabled: true, keys: { openai: connected("…9876") }, models: {} });
    for (const label of ["Auto", "Chat", "Coding", "Search", "Diagram", "PDF Q&amp;A", "PDF", "PPT", "Image"]) {
      expect(html).toContain(`aria-label="${label} provider"`);
    }
    expect(html).toContain("Default (free)");
  });

  it("only offers providers that are connected, and tells the user to connect one first", () => {
    const none = render(<ModelsSettings />, { enabled: true, keys: {}, models: {} });
    expect(none).toContain("Connect a provider above");
    const some = render(<ModelsSettings />, { enabled: true, keys: { anthropic: connected("…4321") }, models: {} });
    const chatSelect = some.split('aria-label="Chat provider"')[1].split("</select>")[0];
    expect(chatSelect).toContain("Anthropic");
    expect(chatSelect).not.toContain("OpenAI");
  });

  it("shows a saved choice with its model", () => {
    const html = render(<ModelsSettings />, {
      enabled: true,
      keys: { anthropic: connected("…4321") },
      models: { auto: { provider: "anthropic", model: "claude-sonnet-5-5" } },
    });
    expect(html).toContain('value="claude-sonnet-5-5"');
  });

  it("flags a key that can no longer be decrypted", () => {
    const html = render(<ModelsSettings />, { enabled: true, keys: { openai: { connected: false, unreadable: true } }, models: {} });
    expect(html).toContain("enter it again");
  });

  it("states that one model handles the whole request and what stays on the server", () => {
    const html = render(<ModelsSettings />, { enabled: true, keys: {}, models: {} });
    expect(html).toMatch(/whole<\/em>\s*request/);
    expect(html).toContain("web search");
    expect(html).toContain("billed to your own account");
  });
});

describe("Settings modal", () => {
  it("opens on General and offers a Models tab", () => {
    const html = render(<SettingsModal />);
    expect(html).toContain('role="tablist"');
    expect(html).toMatch(/aria-selected="true"[^>]*>General/);
    expect(html).toMatch(/aria-selected="false"[^>]*>Models/);
    expect(html).toContain("Custom instructions");
    expect(html).not.toContain("Your API keys");
  });
});
