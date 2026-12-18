import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import { updatePreferences } from "../features/preferences";
import { pushToast, setSettingsOpen } from "../redux/uiSlice";
import { setPreferences } from "../redux/userSlice";
import { AGENTS } from "../utils/agents";
import { toApiError } from "../utils/apiError";
import ModelsSettings from "./ModelsSettings";

const MAX_INSTRUCTIONS = 1500;

function SettingsModal() {
  const dispatch = useDispatch();
  const { user, preferences } = useSelector((state) => state.user);
  const [instructions, setInstructions] = useState(preferences.customInstructions);
  const [defaultAgent, setDefaultAgent] = useState(preferences.defaultAgent);
  const [webContext, setWebContext] = useState(preferences.webContext);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState("general");
  const textareaRef = useRef(null);

  const close = () => dispatch(setSettingsOpen(false));

  useEffect(() => {
    textareaRef.current?.focus();
    const onKeyDown = (event) => event.key === "Escape" && dispatch(setSettingsOpen(false));
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dispatch]);

  const dirty =
    instructions.trim() !== preferences.customInstructions ||
    defaultAgent !== preferences.defaultAgent ||
    webContext !== preferences.webContext;

  const save = async () => {
    setSaving(true);
    try {
      dispatch(setPreferences(await updatePreferences({ customInstructions: instructions.trim(), defaultAgent, webContext })));
      dispatch(pushToast({ type: "success", message: "Settings saved." }));
      close();
    } catch (error) {
      dispatch(pushToast({ type: "error", message: toApiError(error).message }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div role="presentation" onClick={close} className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onClick={(event) => event.stopPropagation()}
        className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/8 bg-[#13151c] p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="settings-title" className="text-lg font-semibold text-slate-100">Settings</h2>
            <p className="mt-0.5 text-xs text-slate-500">Signed in as {user?.email}</p>
          </div>
          <button type="button" aria-label="Close settings" onClick={close} className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-slate-100">
            <X size={18} />
          </button>
        </div>

        <div role="tablist" aria-label="Settings sections" className="mt-4 flex gap-1 border-b border-white/8">
          {[["general", "General"], ["models", "Models"]].map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`settings-tab-${id}`}
              aria-selected={tab === id}
              aria-controls={`settings-panel-${id}`}
              onClick={() => setTab(id)}
              className={`-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${tab === id ? "border-indigo-400 text-slate-100" : "border-transparent text-slate-500 hover:text-slate-300"}`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "general" ? (
          <div role="tabpanel" id="settings-panel-general" aria-labelledby="settings-tab-general">
          <div className="mt-6">
            <label htmlFor="custom-instructions" className="text-sm font-medium text-slate-200">Custom instructions</label>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Tell Omnexa how to respond: your role, preferred tone, languages, or formats. Applied to every conversation.
            </p>
            <textarea
              id="custom-instructions"
              ref={textareaRef}
              value={instructions}
              maxLength={MAX_INSTRUCTIONS}
              rows={4}
              onChange={(event) => setInstructions(event.target.value)}
              placeholder="e.g. I'm a backend engineer. Be concise, prefer TypeScript examples, and show trade-offs."
              className="mt-2 w-full resize-y rounded-xl border border-white/8 bg-white/3 p-3 text-sm leading-relaxed text-slate-200 outline-none transition-colors placeholder:text-slate-600 focus:border-indigo-400/40"
            />
            <p className="mt-1 text-right text-[11px] text-slate-600">{instructions.length}/{MAX_INSTRUCTIONS}</p>
          </div>

          <fieldset className="mt-4">
            <legend className="text-sm font-medium text-slate-200">Default agent</legend>
            <p className="mt-1 text-xs text-slate-500">Preselected when you open Omnexa. You can still switch per message.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {AGENTS.map((agent) => (
                <button
                  key={agent.id}
                  type="button"
                  aria-pressed={defaultAgent === agent.id}
                  onClick={() => setDefaultAgent(agent.id)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${defaultAgent === agent.id ? "border-transparent bg-linear-to-r from-indigo-500 to-violet-600 text-white" : "border-white/8 bg-white/3 text-slate-400 hover:bg-white/8"}`}
                >
                  <agent.icon size={14} aria-hidden="true" /> {agent.label}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="mt-5 flex items-start justify-between gap-4 rounded-xl border border-white/8 bg-white/3 p-3.5">
            <div className="min-w-0">
              <p id="web-context-label" className="text-sm font-medium text-slate-200">Web research for files and diagrams</p>
              <p id="web-context-help" className="mt-1 text-xs leading-relaxed text-slate-500">
                Before writing a PDF or deck, drawing a diagram or coding, Omnexa can run a quick web search when the request
                needs real-world facts (for example "a PDF about a company"). Only a short search query is sent, never your
                uploaded files. Sources are listed in the result.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={webContext}
              aria-labelledby="web-context-label"
              aria-describedby="web-context-help"
              onClick={() => setWebContext((value) => !value)}
              className={`relative mt-0.5 h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${webContext ? "bg-indigo-500" : "bg-white/15"}`}
            >
              <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform motion-reduce:transition-none ${webContext ? "translate-x-5" : ""}`} />
            </button>
          </div>

          <div className="mt-6 flex justify-end gap-2">
            <button type="button" onClick={close} className="cursor-pointer rounded-lg bg-white/8 px-4 py-2 text-sm font-medium text-slate-200 transition-colors hover:bg-white/15">Cancel</button>
            <button
              type="button"
              onClick={save}
              disabled={!dirty || saving}
              className="cursor-pointer rounded-lg bg-linear-to-br from-indigo-500 to-violet-700 px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
          </div>
        ) : (
          <div role="tabpanel" id="settings-panel-models" aria-labelledby="settings-tab-models">
            <ModelsSettings onClose={close} />
          </div>
        )}
      </div>
    </div>
  );
}

export default SettingsModal;
