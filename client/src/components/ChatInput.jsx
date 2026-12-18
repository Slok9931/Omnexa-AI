import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Paperclip, Plus, Send, Square, X } from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import DocumentChips from "./DocumentChips";
import InfinityLoader from "./InfinityLoader";
import { useChatStream } from "../hooks/useChatStream";
import { useDocuments } from "../hooks/useDocuments";
import { useSpeechRecognition } from "../hooks/useSpeechRecognition";
import { pushToast, setSidebarOpen } from "../redux/uiSlice";
import { setSelectedConversation } from "../redux/conversationSlice";
import { AGENTS } from "../utils/agents";
import { ATTACHMENT_ACCEPT, isPdfFile, readAttachment, validateFiles } from "../utils/attachments";
import { describeActiveModel } from "../utils/llmProviders";

const MAX_PROMPT_CHARS = 20_000;
const MAX_TEXTAREA_PX = 200;

function ChatInput() {
  const dispatch = useDispatch();
  const { send, stop } = useChatStream();
  const { upload: uploadPdf } = useDocuments();
  const { selectedConversation, contextLockedIds } = useSelector((state) => state.conversation);
  const { items: documents } = useSelector((state) => state.document);
  const { stream } = useSelector((state) => state.message);
  const { defaultAgent } = useSelector((state) => state.user.preferences);
  const llmSettings = useSelector((state) => state.llm);

  const [value, setValue] = useState("");
  const [files, setFiles] = useState([]);
  // A chip click overrides the default only until the default itself changes
  // (e.g. the user saves new Settings), so a saved default always wins.
  const [override, setOverride] = useState(null);
  const selectedAgent =
    override?.basedOn === defaultAgent
      ? override.agent
      : documents.length > 0 && defaultAgent === "auto"
        ? "rag"
        : defaultAgent;
  const setSelectedAgent = (agent) => setOverride({ agent, basedOn: defaultAgent });
  // When the user chose their own model for this agent, say so: it is billed to their key.
  const ownModel = describeActiveModel(llmSettings, selectedAgent);
  const [dragging, setDragging] = useState(false);
  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);
  const isStreaming = stream.active;
  const contextLocked = Boolean(selectedConversation?._id && contextLockedIds.includes(selectedConversation._id));

  // Refocus the box when the user starts or switches chats.
  useEffect(() => {
    textareaRef.current?.focus();
  }, [selectedConversation?._id]);

  // Grow with the text up to a cap, then scroll.
  useEffect(() => {
    const element = textareaRef.current;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, MAX_TEXTAREA_PX)}px`;
  }, [value]);

  const { supported: voiceSupported, listening, transcribing, toggle: toggleVoice, cancel: cancelVoice } = useSpeechRecognition({
    onTranscript: (text) => setValue((current) => (current ? `${current} ${text}` : text)),
    onError: (message) => dispatch(pushToast({ type: "error", message })),
  });

  const addFiles = async (picked) => {
    if (contextLocked) return;
    // PDFs are indexed on the server for PDF Q&A; everything else is read as text context.
    const pdfs = picked.filter(isPdfFile);
    const incoming = picked.filter((file) => !isPdfFile(file));

    if (incoming.length) {
      const { accepted, rejected } = validateFiles(files, incoming);
      rejected.forEach(({ name, reason }) => dispatch(pushToast({ type: "error", message: `${name}: ${reason}` })));

      const read = await Promise.all(accepted.map(readAttachment));
      const attachments = read.filter(Boolean);
      if (attachments.length < accepted.length) dispatch(pushToast({ type: "error", message: "Binary files cannot be attached." }));
      setFiles((current) => [...current, ...attachments]);
    }

    for (const pdf of pdfs) {
      // One at a time: each upload creates the conversation if needed and reports its own result.
      if (await uploadPdf(pdf)) setSelectedAgent("rag");
    }
  };

  const submit = async () => {
    const prompt = value.trim();
    if (!prompt || isStreaming || contextLocked) return;
    // A recording in progress belongs to the draft being sent, so drop it rather
    // than transcribing it into a composer that has just been cleared.
    cancelVoice();

    const attachments = files;
    setValue("");
    setFiles([]);
    const sent = await send({ prompt, agent: selectedAgent, attachments });
    if (!sent) {
      // Nothing left the browser: put the draft back.
      setValue((current) => current || prompt);
      setFiles((current) => (current.length ? current : attachments));
    }
  };

  const canSend = value.trim().length > 0 && !isStreaming && !contextLocked;

  return (
    <div className="w-full overflow-hidden bg-[#0d0f14] px-3 py-4 md:px-5">
      {contextLocked && (
        <div role="status" className="mx-auto mb-3 flex max-w-4xl flex-col gap-3 rounded-xl border border-amber-300/15 bg-amber-300/6 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-amber-100">This conversation has reached its context window.</p>
            <p className="mt-0.5 text-xs text-amber-100/60">Start a new chat to continue.</p>
          </div>
          <button
            type="button"
            onClick={() => {
              dispatch(setSelectedConversation(null));
              dispatch(setSidebarOpen(false));
            }}
            className="inline-flex w-fit shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-amber-200/10 px-3 py-2 text-xs font-medium text-amber-100 transition-colors hover:bg-amber-200/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-200/70"
          >
            <Plus size={14} aria-hidden="true" /> New chat
          </button>
        </div>
      )}
      <div
        onDragOver={(event) => {
          if (contextLocked) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          if (contextLocked) return;
          event.preventDefault();
          setDragging(false);
          addFiles([...event.dataTransfer.files]);
        }}
        className={`mx-auto flex max-w-4xl flex-col gap-2 rounded-2xl border px-4 pb-3 pt-3.5 transition-colors ${dragging ? "border-indigo-400/60 bg-indigo-500/8" : "border-white/7 bg-white/3"}`}
      >
        <div role="group" aria-label="Agent" className="flex w-full flex-wrap gap-2 pb-0.5">
          {AGENTS.map((agent) => (
            <button
              key={agent.id}
              type="button"
              title={agent.hint}
              aria-pressed={selectedAgent === agent.id}
              disabled={contextLocked}
              onClick={() => setSelectedAgent(agent.id)}
              className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-2 text-xs font-medium transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:cursor-not-allowed disabled:opacity-50 ${selectedAgent === agent.id ? "border-transparent bg-linear-to-r from-indigo-500 to-violet-600 text-white shadow-[0_1px_8px_rgba(99,102,241,.35)]" : "border-white/6 bg-white/3 text-slate-400 hover:bg-white/7"}`}
            >
              <agent.icon size={16} aria-hidden="true" />
              {agent.label}
            </button>
          ))}
        </div>

        {ownModel && (
          <p className="px-1 text-[11px] text-slate-500">
            Answering with <span className="font-medium text-slate-300">{ownModel.model}</span> using your {ownModel.provider} key.
          </p>
        )}

        <DocumentChips />

        {files.length > 0 && (
          <ul aria-label="Attached files" className="flex flex-wrap gap-2">
            {files.map((file) => (
              <li key={file.name} className="flex max-w-full items-center gap-2 rounded-lg border border-white/8 bg-white/5 py-1 pl-2.5 pr-1 text-xs text-slate-300">
                <span className="truncate">{file.name}</span>
                <span className="shrink-0 text-slate-500">{Math.max(1, Math.round(file.size / 1000))} KB</span>
                <button
                  type="button"
                  aria-label={`Remove ${file.name}`}
                  onClick={() => setFiles((current) => current.filter((item) => item.name !== file.name))}
                  className="cursor-pointer rounded p-1 text-slate-500 transition-colors hover:bg-white/10 hover:text-slate-200"
                >
                  <X size={12} />
                </button>
              </li>
            ))}
          </ul>
        )}

        <textarea
          ref={textareaRef}
          aria-label="Message"
          disabled={contextLocked}
          className="chat-prompt w-full resize-none bg-transparent text-[14px] leading-relaxed text-slate-200 outline-none placeholder:text-slate-600 scrollbar-none [&::-webkit-scrollbar]:hidden"
          placeholder={contextLocked ? "This conversation is locked. Start a new chat to continue." : listening ? "Listening…" : selectedAgent === "rag" ? "Ask a question about your PDF…" : "Ask anything…  (Shift+Enter for a new line)"}
          rows={2}
          maxLength={MAX_PROMPT_CHARS}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
        />

        <div className="flex items-center justify-between">
          <div className="-ml-2 flex items-center gap-1">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              hidden
              disabled={contextLocked}
              accept={ATTACHMENT_ACCEPT}
              onChange={(event) => {
                addFiles([...event.target.files]);
                event.target.value = "";
              }}
            />
            <button
              type="button"
              aria-label="Attach files or a PDF"
              title="Attach a PDF to chat with it, or text and code files"
              disabled={contextLocked}
              onClick={() => fileInputRef.current.click()}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-all duration-150 hover:scale-105 hover:text-slate-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Paperclip size={16} />
            </button>
            <span className="text-[11px] leading-4 text-slate-500">
              PDFs (to chat with) or text and code files (.txt, .md, .json, .js, .py)
            </span>
          </div>

          <div className="flex items-center gap-1">
            {(listening || transcribing) && (listening ? (
              <span role="status" className="mr-1 inline-flex items-center gap-2 rounded-full border border-red-400/15 bg-red-400/5 px-2.5 py-1 text-[11px] font-medium text-red-200/90">
                  <span aria-hidden="true" className="voice-wave flex h-3 items-center gap-0.5">
                    {[0, 1, 2, 3, 4].map((bar) => <span key={bar} className="voice-wave-bar" style={{ animationDelay: `${bar * 90}ms` }} />)}
                  </span>
                Listening…
              </span>
            ) : <InfinityLoader label="Transcribing…" size="xs" className="mr-1 rounded-full border border-red-400/15 bg-red-400/5 px-2.5 py-1 gap-2! text-[11px]! font-medium! text-red-200/90! [&_svg]:text-red-200/90!" />)}
            {voiceSupported && (
              <button
                type="button"
                aria-label={listening ? "Stop voice input" : "Start voice input"}
                aria-pressed={listening}
                title={listening ? "Stop voice input" : "Dictate"}
                disabled={contextLocked}
                onClick={toggleVoice}
                className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-all duration-150 hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${listening ? "animate-pulse bg-red-500/20 text-red-300 motion-reduce:animate-none" : "text-slate-500 hover:text-slate-300"}`}
              >
                {listening ? <MicOff size={16} /> : <Mic size={16} />}
              </button>
            )}
            {isStreaming ? (
              <button
                type="button"
                aria-label="Stop generating"
                title="Stop generating (Esc)"
                onClick={stop}
                className="flex cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/10 p-2 text-white transition-colors hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
              >
                <Square size={16} fill="currentColor" />
              </button>
            ) : (
              <button
                type="button"
                aria-label="Send message"
                title={canSend ? "Send message" : "Type a message or attach a file first"}
                disabled={!canSend}
                onClick={submit}
                className={`flex items-center justify-center rounded-lg border border-transparent bg-linear-to-br from-indigo-500 to-violet-700 p-2 text-sm font-medium text-white transition-opacity duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 ${canSend ? "cursor-pointer hover:opacity-90" : "cursor-not-allowed opacity-50"}`}
              >
                <Send size={16} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default ChatInput;
