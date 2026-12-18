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

/** The provider dropdown's trigger button for an agent (options only render while it is open). */
const providerButton = (html, label) => {
  const tag = html.match(new RegExp(`<button[^>]*aria-label="${label} model provider"[^>]*>`))?.[0];
  const text = tag ? html.split(tag)[1].split("</button>")[0] : "";
  return { exists: Boolean(tag), disabled: /\sdisabled(=|\s|>)/.test(tag ?? ""), text: text.replace(/<[^>]+>/g, "") };
};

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
      const button = providerButton(html, label);
      expect(button.exists, label).toBe(true);
      expect(button.text, label).toBe("Default (free)");
      expect(button.disabled, label).toBe(false);
    }
  });

  it("with no provider connected, no agent can pick one and the user is told to connect first", () => {
    const html = render(<ModelsSettings />, { enabled: true, keys: {}, models: {} });
    expect(html).toContain("Connect a provider above");
    for (const label of ["Auto", "Chat", "PDF", "Image"]) expect(providerButton(html, label).disabled, label).toBe(true);
  });

  it("shows the provider each agent is set to", () => {
    const html = render(<ModelsSettings />, {
      enabled: true,
      keys: { anthropic: connected("…4321"), openai: connected("…9876") },
      models: { chat: { provider: "anthropic", model: "claude-sonnet-5-5" }, coding: { provider: "openai", model: "gpt-5.5" } },
    });
    expect(providerButton(html, "Chat").text).toBe("Anthropic");
    expect(providerButton(html, "Coding").text).toBe("OpenAI");
    expect(providerButton(html, "PDF").text).toBe("Default (free)");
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

  it("explains how Auto, single agents and file agents behave", () => {
    const html = render(<ModelsSettings />, { enabled: true, keys: {}, models: {} });
    expect(html).toMatch(/whole<\/em>\s*task/);
    expect(html).toContain("plans the request and decides which agents work on it");
    expect(html).toContain("uses the Auto model inside Auto");
    expect(html).toContain("creates the file itself");
    expect(html).toContain("Web search results");
    expect(html).toContain("billed to your own account");
  });

  it("cannot pick a provider for the Image agent when none of the connected ones can draw", () => {
    const html = render(<ModelsSettings />, { enabled: true, keys: { anthropic: connected("…4321") }, models: {} });
    expect(providerButton(html, "Image").disabled).toBe(true);
    expect(providerButton(html, "PDF").disabled, "Anthropic can still build PDFs").toBe(false);
    const withOpenAI = render(<ModelsSettings />, { enabled: true, keys: { anthropic: connected("…4321"), openai: connected("…9876") }, models: {} });
    expect(providerButton(withOpenAI, "Image").disabled).toBe(false);
  });

  it("says what a chosen model will do for that agent", () => {
    const html = render(<ModelsSettings />, {
      enabled: true,
      keys: { anthropic: connected("…4321"), google: connected("…1111") },
      models: { pdf: { provider: "anthropic", model: "claude-sonnet-5-5" }, ppt: { provider: "google", model: "gemini-x" }, auto: { provider: "anthropic", model: "claude-sonnet-5-5" } },
    });
    expect(html).toContain("Anthropic creates the PDF file itself.");
    expect(html).toContain("Google Gemini can&#x27;t build files itself");
    expect(html).toContain("plans the request and decides which agents");
  });

  it("tells a user who only has Anthropic that the Image agent needs another provider", () => {
    const html = render(<ModelsSettings />, { enabled: true, keys: { anthropic: connected("…4321") }, models: {} });
    expect(html).toContain("Connect OpenAI, Google Gemini or OpenRouter to pick an image model.");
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
