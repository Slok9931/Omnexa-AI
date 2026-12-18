import { useEffect, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import { getLlmSettings, testLlmKey, updateLlmSettings } from "../features/llmSettings";
import { setLlmSettings } from "../redux/llmSlice";
import { pushToast } from "../redux/uiSlice";
import { AGENTS } from "../utils/agents";
import { toApiError } from "../utils/apiError";
import { PROVIDERS, buildModelChanges, describeSlotChoice, draftFromSaved, modelSuggestions, providersForSlot, reconcileDraft } from "../utils/llmProviders";

const MIN_KEY_LENGTH = 8;
const fieldClass = "rounded-lg border border-white/8 bg-white/3 px-3 py-2 text-sm text-slate-200 outline-none transition-colors placeholder:text-slate-600 focus:border-indigo-400/40";
const smallButton = "cursor-pointer rounded-lg px-3 py-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40";
const dropdownTriggerClass = `${fieldClass} flex h-10 w-full items-center justify-between gap-3 text-left`;
const dropdownMenuClass = "absolute inset-x-0 top-full z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-white/10 bg-[#1b1d26] p-1.5 shadow-xl";
const dropdownOptionClass = "flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-slate-300 transition-colors hover:bg-white/8 hover:text-white";

function ModelPicker({ agent, value, options, onChange }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const filtered = options.filter((model) => model.toLowerCase().includes(query.toLowerCase()));
  const choose = (model) => {
    onChange(model);
    setOpen(false);
  };

  return (
    <div className="relative min-w-0 flex-1">
      <div className={`${dropdownTriggerClass} gap-2 p-0 focus-within:border-indigo-400/40`}>
        <input
          aria-label={`${agent} model`}
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={`model-options-${agent}`}
          role="combobox"
          value={value}
          onFocus={(event) => { setQuery(""); setOpen(true); event.currentTarget.select(); }}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onChange={(event) => { setQuery(event.target.value); onChange(event.target.value); setOpen(true); }}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
            if (event.key === "Enter" && open && filtered.length) {
              event.preventDefault();
              choose(filtered[0]);
            }
          }}
          placeholder={options[0] ?? "Enter model ID"}
          spellCheck={false}
          autoComplete="off"
          className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm text-slate-200 outline-none placeholder:text-slate-600"
        />
        <button
          type="button"
          aria-label={`${open ? "Hide" : "Show"} ${agent} model options`}
          aria-expanded={open}
          onClick={() => { setQuery(""); setOpen((shown) => !shown); }}
          className="mr-2 cursor-pointer rounded p-1 text-slate-500 transition-colors hover:bg-white/8 hover:text-slate-200"
        >
          <ChevronDown size={15} className={`transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <ul id={`model-options-${agent}`} role="listbox" aria-label={`${agent} model options`} className={dropdownMenuClass}>
          {filtered.length ? filtered.map((model) => (
            <li key={model} role="option" aria-selected={value === model}>
              <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => choose(model)} className={dropdownOptionClass}>
                <span className="truncate">{model}</span>
                {value === model && <Check size={14} className="ml-2 shrink-0 text-indigo-300" aria-hidden="true" />}
              </button>
            </li>
          )) : (
            <li className="px-2.5 py-2 text-xs text-slate-500">No suggested models. Your custom model ID will be used.</li>
          )}
        </ul>
      )}
    </div>
  );
}

function ProviderPicker({ agent, value, providers, disabled, onChange }) {
  const [open, setOpen] = useState(false);
  const options = [{ id: "", label: "Default (free)" }, ...providers];
  const selected = options.find((provider) => provider.id === value) ?? options[0];

  return (
    <div className="relative sm:w-44">
      <button
        type="button"
        aria-label={`${agent} model provider`}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((shown) => !shown)}
        onKeyDown={(event) => event.key === "Escape" && setOpen(false)}
        className={`${dropdownTriggerClass} cursor-pointer disabled:cursor-not-allowed disabled:opacity-50`}
      >
        <span className="truncate">{selected.label}</span>
        <ChevronDown size={15} className={`shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && !disabled && (
        <ul role="listbox" aria-label={`${agent} model provider options`} className={dropdownMenuClass}>
          {options.map((provider) => (
            <li key={provider.id || "default"} role="option" aria-selected={value === provider.id}>
              <button
                type="button"
                onClick={() => { onChange(provider.id); setOpen(false); }}
                className={dropdownOptionClass}
              >
                <span>{provider.label}</span>
                {value === provider.id && <Check size={14} className="shrink-0 text-indigo-300" aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** One provider: connect, test and remove an API key. The key is sent once and never shown again. */
function ProviderKeyCard({ provider, status, onSettings, onTested }) {
  const dispatch = useDispatch();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);
  const connected = Boolean(status?.connected);
  const typed = value.trim();

  const run = async (kind, task) => {
    setBusy(kind);
    setNote(null);
    try {
      await task();
    } catch (error) {
      setNote({ ok: false, text: toApiError(error).message });
    } finally {
      setBusy(null);
    }
  };

  const save = () =>
    run("save", async () => {
      onSettings(await updateLlmSettings({ keys: { [provider.id]: typed } }));
      setValue("");
      dispatch(pushToast({ type: "success", message: `${provider.label} key saved.` }));
    });

  const remove = () =>
    run("remove", async () => {
      onSettings(await updateLlmSettings({ keys: { [provider.id]: null } }));
      setNote(null);
      dispatch(pushToast({ type: "success", message: `${provider.label} key removed.` }));
    });

  const test = () =>
    run("test", async () => {
      const result = await testLlmKey(provider.id, typed || undefined);
      onTested(provider.id, { models: result.models, imageModels: result.imageModels ?? [] });
      const count = result.models.length + (result.imageModels?.length ?? 0);
      setNote({ ok: true, text: count ? `Key works. ${count} models available.` : "Key works." });
    });

  return (
    <li className="rounded-xl border border-white/8 bg-white/3 p-3.5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-slate-200">{provider.label}</p>
        <span className={`text-xs ${connected ? "text-emerald-400" : status?.unreadable ? "text-amber-400" : "text-slate-500"}`}>
          {connected ? `Connected ${status.hint}` : status?.unreadable ? "Key unreadable, enter it again" : "Not connected"}
        </span>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <input
          type="password"
          aria-label={`${provider.label} API key`}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={connected ? "Paste a new key to replace it" : provider.placeholder}
          autoComplete="off"
          spellCheck={false}
          data-1p-ignore
          data-lpignore="true"
          className={`${fieldClass} min-w-0 flex-1`}
        />
        <button type="button" onClick={save} disabled={busy !== null || typed.length < MIN_KEY_LENGTH} className={`${smallButton} bg-linear-to-br from-indigo-500 to-violet-700 text-white hover:opacity-90`}>
          {busy === "save" ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={test} disabled={busy !== null || (!connected && typed.length < MIN_KEY_LENGTH)} className={`${smallButton} bg-white/8 text-slate-200 hover:bg-white/15`}>
          {busy === "test" ? "Testing…" : "Test"}
        </button>
        {connected && (
          <button type="button" onClick={remove} disabled={busy !== null} className={`${smallButton} bg-white/8 text-red-300 hover:bg-red-500/15`}>
            {busy === "remove" ? "Removing…" : "Remove"}
          </button>
        )}
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-3 text-[11px]">
        <p role="status" className={note ? (note.ok ? "text-emerald-400" : "text-red-400") : "text-slate-600"}>
          {note?.text ?? "Test checks the key without saving it."}
        </p>
        <a href={provider.keysUrl} target="_blank" rel="noreferrer noopener" className="shrink-0 text-indigo-300 hover:underline">
          Get a key
        </a>
      </div>
    </li>
  );
}

/** Rows are only built once settings are loaded, so their editable state can start from them. */
function ModelsEditor({ settings, onClose }) {
  const dispatch = useDispatch();
  const [draft, setDraft] = useState(() => draftFromSaved(settings.models));
  const [tested, setTested] = useState({});
  const [saving, setSaving] = useState(false);

  const connected = PROVIDERS.filter((provider) => settings.keys[provider.id]?.connected);
  const { changes, invalid } = buildModelChanges(settings.models, draft);
  const dirty = Object.keys(changes).length > 0;

  // Fresh settings from the server; rows pointing at a provider that is no longer connected go back to default.
  const applySettings = (next) => {
    dispatch(setLlmSettings(next));
    setDraft((rows) => reconcileDraft(rows, next.keys));
  };

  const setRow = (slot, row) => setDraft((rows) => ({ ...rows, [slot]: row }));

  const chooseProvider = (slot, providerId) => {
    const saved = settings.models[slot];
    const model = !providerId ? "" : saved?.provider === providerId ? saved.model : (modelSuggestions(providerId, tested[providerId], slot)[0] ?? "");
    setRow(slot, { provider: providerId, model });
  };

  const save = async () => {
    if (invalid.length) {
      const names = invalid.map((slot) => AGENTS.find((agent) => agent.id === slot)?.label).join(", ");
      dispatch(pushToast({ type: "error", message: `Enter a valid model name for: ${names}.` }));
      return;
    }
    setSaving(true);
    try {
      const next = await updateLlmSettings({ models: changes });
      dispatch(setLlmSettings(next));
      setDraft(draftFromSaved(next.models));
      dispatch(pushToast({ type: "success", message: "Model choices saved." }));
    } catch (error) {
      dispatch(pushToast({ type: "error", message: toApiError(error).message }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <section className="mt-5 scrollbar-none [&::-webkit-scrollbar]:hidden">
        <h3 className="text-sm font-medium text-slate-200">Your API keys</h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          Keys are encrypted before they are stored and are never shown again. Calls made with them are billed to your own account.
        </p>
        <ul className="mt-3 flex flex-col gap-2.5">
          {PROVIDERS.map((provider) => (
            <ProviderKeyCard
              key={provider.id}
              provider={provider}
              status={settings.keys[provider.id]}
              onSettings={applySettings}
              onTested={(id, models) => setTested((current) => ({ ...current, [id]: models }))}
            />
          ))}
        </ul>
      </section>

      <section className="mt-6">
        <h3 className="text-sm font-medium text-slate-200">Model for each agent</h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          Pick the agent you use in the chat box and the model you choose does that agent&apos;s <em>whole</em> task, from understanding the request to the
          finished answer. <strong className="font-medium text-slate-400">Auto</strong> plans the request and decides which agents work on it, then each agent
          runs on its own model; an agent left on Default uses the Auto model inside Auto. Agents on Default use Omnexa&apos;s free models when you pick them directly.
        </p>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          For <strong className="font-medium text-slate-400">PDF</strong>, <strong className="font-medium text-slate-400">PPT</strong> and{" "}
          <strong className="font-medium text-slate-400">Image</strong> your model creates the file itself, so the result is the model&apos;s own work.
        </p>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          Choose Test on a connected key to load its full model list, including larger models. You can also enter any model ID your provider allows.
        </p>
        {connected.length === 0 && <p className="mt-2 text-xs text-amber-400/90">Connect a provider above to choose its models.</p>}
        <ul className="mt-3 flex flex-col gap-2">
          {AGENTS.map((agent) => {
            const row = draft[agent.id];
            const suggestions = row.provider ? modelSuggestions(row.provider, tested[row.provider], agent.id) : [];
            const offered = providersForSlot(agent.id, connected);
            return (
              <li key={agent.id} className="flex flex-col gap-2 rounded-xl border border-white/8 bg-white/3 p-3 sm:flex-row sm:flex-wrap sm:items-center">
                <p className="flex w-28 shrink-0 items-center gap-1.5 text-sm text-slate-300">
                  <agent.icon size={14} aria-hidden="true" /> {agent.label}
                </p>
                <ProviderPicker
                  agent={agent.label}
                  value={row.provider}
                  providers={offered}
                  disabled={offered.length === 0}
                  onChange={(providerId) => chooseProvider(agent.id, providerId)}
                />
                {row.provider && (
                  <ModelPicker
                    agent={agent.label}
                    value={row.model}
                    options={suggestions}
                    onChange={(model) => setRow(agent.id, { ...row, model })}
                  />
                )}
                {row.provider && <p className="w-full text-[11px] leading-snug text-slate-500 sm:pl-30">{describeSlotChoice(agent.id, row.provider)}</p>}
                {agent.id === "image" && connected.length > 0 && offered.length === 0 && (
                  <p className="text-[11px] text-amber-400/90">Connect OpenAI, Google Gemini or OpenRouter to pick an image model.</p>
                )}
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-[11px] leading-relaxed text-slate-600">
          Web search results and PDF Q&amp;A embeddings always stay on Omnexa&apos;s services (they are not a chat model). Image in Auto uses Omnexa&apos;s image service unless you pick an image model for the Image agent.
        </p>
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={`${smallButton} bg-white/8 px-4 py-2 text-sm text-slate-200 hover:bg-white/15`}>
            Close
          </button>
          <button type="button" onClick={save} disabled={!dirty || saving} className={`${smallButton} bg-linear-to-br from-indigo-500 to-violet-700 px-4 py-2 text-sm text-white hover:opacity-90`}>
            {saving ? "Saving…" : "Save models"}
          </button>
        </div>
      </section>
    </>
  );
}

function ModelsSettings({ onClose }) {
  const dispatch = useDispatch();
  const settings = useSelector((state) => state.llm);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getLlmSettings()
      .then((loaded) => !cancelled && dispatch(setLlmSettings(loaded)))
      .catch((failure) => !cancelled && setError(toApiError(failure).message));
    return () => {
      cancelled = true;
    };
  }, [dispatch]);

  if (!settings.loaded) {
    return <p className="mt-6 text-sm text-slate-500">{error ?? "Loading…"}</p>;
  }
  if (!settings.enabled) {
    return <p className="mt-6 rounded-xl border border-white/8 bg-white/3 p-3.5 text-sm text-slate-400">Using your own API keys is not enabled on this server.</p>;
  }
  return <ModelsEditor settings={settings} onClose={onClose} />;
}

export default ModelsSettings;
