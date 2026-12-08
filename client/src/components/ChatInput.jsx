import {
  Code2,
  FileText,
  Globe,
  ImageIcon,
  MessageSquare,
  Mic,
  Paperclip,
  Presentation,
  Send,
  Zap,
} from "lucide-react";
import { useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { sendMessage } from "../features/sendMessage";
import { createConversation } from "../features/createConversation";
import {
  addConversation,
  setConversationTitle,
  setSelectedConversation,
} from "../redux/conversationSlice";
import { addMessage, setArtifacts, openArtifact } from "../redux/messageSlice";
import { updateConversation } from "../features/updateConversation";

function ChatInput() {
  const [value, setValue] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [selectedAgent, setSelectedAgent] = useState("auto");
  const sendInProgress = useRef(false);
  const dispatch = useDispatch();
  const { selectedConversation } = useSelector((state) => state.conversation);
  const sendMes = async () => {
    const prompt = value.trim();
    if (!prompt || sendInProgress.current) return;
    sendInProgress.current = true;
    setIsSending(true);
    try {
      let conversation = selectedConversation;
      if (!conversation?._id) {
        conversation = await createConversation();
        if (!conversation?._id) return;
        dispatch(addConversation(conversation));
        dispatch(setSelectedConversation(conversation));
      }
      if (conversation.title === "New Conversation") {
        const title = prompt.substring(0, 20) + "...";
        await updateConversation({ id: conversation._id, title });
        dispatch(setConversationTitle({ id: conversation._id, title }));
        conversation = { ...conversation, title };
        dispatch(setSelectedConversation(conversation));
      }
      dispatch(addMessage({ role: "user", content: value.trim() }));
      setValue("");
      const response = await sendMessage({
        conversationId: conversation._id,
        prompt,
        agent: selectedAgent,
      });
      if (typeof response?.answer === "string") {
        dispatch(
          addMessage({
            role: "assistant",
            content: response?.answer,
            images: response?.images,
            artifacts: response?.artifacts,
          }),
        );
        const artifacts = response.artifacts || [];
        dispatch(setArtifacts(artifacts));
        if (artifacts.length > 0) {
          dispatch(openArtifact(artifacts.at(-1).id));
        }
        setValue("");
      }
    } finally {
      sendInProgress.current = false;
      setIsSending(false);
    }
  };

  const agents = [
    {
      id: "auto",
      icon: Zap,
      label: "Auto",
    },
    {
      id: "chat",
      icon: MessageSquare,
      label: "Chat",
    },
    {
      id: "coding",
      icon: Code2,
      label: "Coding",
    },
    {
      id: "pdf",
      icon: FileText,
      label: "PDF",
    },
    {
      id: "ppt",
      icon: Presentation,
      label: "PPT",
    },
    {
      id: "image",
      icon: ImageIcon,
      label: "Image",
    },
    {
      id: "search",
      icon: Globe,
      label: "Search",
    },
  ];
  return (
    <div className="w-full overflow-hidden px-3 md:px-5 py-4 bg-[#0d0f14]">
      <div className="flex flex-col gap-2 bg-white/3 border border-white/7 rounded-2xl px-4 pt-3.5 pb-3">
        <div className="flex w-full gap-2 pr-2 flex-wrap">
          {agents.map((agent) => (
            <button
              key={agent.id}
              onClick={() => setSelectedAgent(agent.id)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-medium border transition-all cursor-pointer ${selectedAgent === agent.id ? "bg-linear-to-r from-indigo-500 to-violet-600 text-white border-transparent shadow-[0_1px_8px_rgba(99,102,241,.35)]" : "bg-white/3 text-slate-400 border-white/6 hover:bg-white/7"}`}
            >
              <agent.icon size={16} />
              {agent.label}
            </button>
          ))}
        </div>
        {isSending && (
          <p role="status" className="animate-pulse text-xs text-indigo-300 motion-reduce:animate-none">
            Working on it. Files and images can take a minute.
          </p>
        )}
        <textarea
          className="w-full scrollbar-none [&::-webkit-scrollbar]:hidden disabled:opacity-50 bg-transparent text-[14px] text-slate-200 placeholder:text-slate-600 leading-relaxed resize-none outline-none"
          placeholder="Ask anything..."
          rows={2}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              sendMes();
            }
          }}
        />
        <div className="flex items-center justify-between">
          <button className="flex items-center justify-center w-8 h-8 rounded-lg text-slate-600 hover:text-slate-400 hover:scale-105 -ml-2 transition-all duration-150 bg-transparent cursor-pointer">
            <Paperclip size={16} />
          </button>
          <div className="flex items-center gap-1">
            <button className="flex items-center justify-center w-8 h-8 rounded-lg text-slate-600 hover:text-slate-400 hover:scale-105 transition-all duration-150 bg-transparent cursor-pointer">
              <Mic size={16} />
            </button>
            <button
              className={`flex items-center justify-center p-2 rounded-lg text-sm font-medium text-white border border-transparent transition-opacity duration-150 ${!value.trim() || isSending ? "opacity-50 cursor-not-allowed" : "hover:opacity-90 cursor-pointer"} bg-linear-to-br from-indigo-500 to-violet-700`}
              disabled={!value.trim() || isSending}
              onClick={sendMes}
            >
              <Send size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ChatInput;
