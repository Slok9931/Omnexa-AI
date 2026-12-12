import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowDown, RefreshCw } from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import MessageBubble from "./MessageBubble";
import MessageArtifacts from "./MessageArtifacts";
import { useChatStream } from "../hooks/useChatStream";
import { sendFeedback } from "../features/messages";
import { updateMessage } from "../redux/messageSlice";
import { pushToast } from "../redux/uiSlice";
import { SUGGESTIONS, getAgent } from "../utils/agents";
import { toApiError } from "../utils/apiError";

const STICK_THRESHOLD_PX = 120;

function EmptyState({ onPick }) {
  return (
    <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center gap-4 text-center">
      {/* The header carries the brand on narrow screens, so the hero is desktop-only. */}
      <div className="hidden flex-col items-center gap-4 sm:flex">
        <img src="/Logo.png" alt="" className="mx-auto h-12" />
        <img src="/Name.png" alt="Omnexa AI" className="mx-auto h-12" />
      </div>
      <p className="text-[15px] font-semibold tracking-tight text-slate-400">How can I assist you today?</p>
      <p className="max-w-sm text-[13px] leading-relaxed text-slate-600">
        Ask anything, or try an agent: search the web with sources, draw diagrams, build projects, and generate PDFs and decks.
      </p>
      <div className="mt-2 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
        {SUGGESTIONS.map((suggestion) => {
          const agent = getAgent(suggestion.agent);
          return (
            <button
              key={suggestion.title}
              type="button"
              onClick={() => onPick(suggestion)}
              className="group flex cursor-pointer flex-col items-start gap-1.5 rounded-xl border border-white/8 bg-white/3 p-3.5 text-left transition-colors hover:border-indigo-400/30 hover:bg-indigo-500/8 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-indigo-300">
                <agent.icon size={13} aria-hidden="true" /> {agent.label}
              </span>
              <span className="text-[13px] text-slate-200">{suggestion.title}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ChatMessage() {
  const dispatch = useDispatch();
  const { send, regenerate, retry } = useChatStream();
  const { selectedConversation, contextLockedIds } = useSelector((state) => state.conversation);
  const { messages, stream } = useSelector((state) => state.message);

  const scrollerRef = useRef(null);
  const contentRef = useRef(null);
  const stickToBottom = useRef(true);
  const [showJump, setShowJump] = useState(false);

  const scrollToBottom = useCallback((behavior = "auto") => {
    const element = scrollerRef.current;
    if (element) element.scrollTo({ top: element.scrollHeight, behavior });
  }, []);

  const handleScroll = () => {
    const element = scrollerRef.current;
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    stickToBottom.current = distance < STICK_THRESHOLD_PX;
    setShowJump(!stickToBottom.current);
  };

  // Follow new content only while the reader is already at the bottom.
  useEffect(() => {
    if (stickToBottom.current) scrollToBottom();
  }, [messages.length, stream.text, stream.status, stream.error, scrollToBottom]);

  // Content can grow after render (diagrams, images, code highlighting), so
  // also follow height changes while the reader is pinned to the bottom.
  const hasContent = Boolean(selectedConversation) && (messages.length > 0 || stream.active);
  useEffect(() => {
    const content = contentRef.current;
    if (!content) return undefined;
    const observer = new ResizeObserver(() => {
      if (stickToBottom.current) scrollToBottom();
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [hasContent, scrollToBottom]);

  // Sending a message always jumps to the bottom.
  const lastRole = messages.at(-1)?.role;
  useEffect(() => {
    if (lastRole === "user") {
      stickToBottom.current = true;
      scrollToBottom("smooth");
    }
  }, [messages.length, lastRole, scrollToBottom]);

  const handleFeedback = async (message, next) => {
    const previous = message.feedback ?? null;
    dispatch(updateMessage({ id: message._id, changes: { feedback: next } }));
    try {
      await sendFeedback(selectedConversation._id, message._id, next);
    } catch (error) {
      dispatch(updateMessage({ id: message._id, changes: { feedback: previous } }));
      dispatch(pushToast({ type: "error", message: toApiError(error).message }));
    }
  };

  const lastIndex = messages.length - 1;
  const contextLocked = Boolean(selectedConversation?._id && contextLockedIds.includes(selectedConversation._id));
  const showStreamBubble = stream.active || (stream.error && stream.text);

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        role="log"
        aria-live="polite"
        aria-busy={stream.active}
        aria-label="Conversation"
        className="h-full overflow-y-auto p-4 scrollbar-none md:p-6 [&::-webkit-scrollbar]:hidden"
      >
        {hasContent ? (
          <div ref={contentRef} className="mx-auto max-w-4xl space-y-5">
            {messages.map((message, index) => {
              const isLocal = String(message._id ?? "").startsWith("local-");
              return (
                <div key={message._id ?? `${message.role}-${index}`}>
                  <MessageBubble
                    role={message.role}
                    content={message.content}
                    images={message.images}
                    sources={message.sources}
                    attachments={message.attachments}
                    feedback={message.feedback}
                    agent={message.agent}
                    partial={message.partial}
                    canRegenerate={message.role === "assistant" && index === lastIndex && !stream.active && !contextLocked}
                    onRegenerate={regenerate}
                    onFeedback={message.role === "assistant" && !isLocal ? (next) => handleFeedback(message, next) : undefined}
                  />
                  <MessageArtifacts artifacts={message.artifacts} />
                </div>
              );
            })}

            {showStreamBubble && (
              <div>
                <MessageBubble role="assistant" content={stream.text} sources={stream.sources} isStreaming={stream.active} />
                {stream.active && stream.status && (
                  <p role="status" className="-mt-3 mb-4 ml-11 animate-pulse text-xs text-indigo-300 motion-reduce:animate-none">
                    {stream.status}
                  </p>
                )}
              </div>
            )}

            {stream.error && (
              <div role="alert" className="ml-11 flex items-start gap-3 rounded-xl border border-red-400/20 bg-red-500/8 p-3.5 text-sm text-red-200">
                <AlertCircle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p>{stream.error}</p>
                  {!contextLocked && <button
                    type="button"
                    onClick={retry}
                    className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                  >
                    <RefreshCw size={13} aria-hidden="true" /> Try again
                  </button>}
                </div>
              </div>
            )}
          </div>
        ) : (
          <EmptyState onPick={({ prompt, agent }) => send({ prompt, agent })} />
        )}
      </div>

      {showJump && hasContent && (
        <button
          type="button"
          onClick={() => scrollToBottom("smooth")}
          aria-label="Scroll to latest message"
          className="absolute bottom-3 left-1/2 flex h-9 w-9 -translate-x-1/2 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-[#1a1d27] text-slate-300 shadow-lg transition-colors hover:bg-[#222633] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <ArrowDown size={16} />
        </button>
      )}
    </div>
  );
}

export default ChatMessage;
