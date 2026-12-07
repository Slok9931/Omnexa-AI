import { MessageSquare } from "lucide-react";
import React from "react";
import { useSelector } from "react-redux";

function ChatNav() {
  const { selectedConversation } = useSelector((state) => state.conversation);
  const { messages } = useSelector((state) => state.message);
  return (
    <>
      {selectedConversation && (
        <div className="h-18 flex items-center px-5 gap-2.5 bg-[#0d0f14]">
          <div className="flex items-center justify-center w-7 h-7 rounded-lg bg-indigo-500/10 border border-indigo-500/20">
            <MessageSquare size={16} className="text-indigo-400" />
          </div>
          <div className="text-[16px] font-medium text-slate-100 tracking-tight">
            {selectedConversation
              ? selectedConversation.title
              : "New Conversation"}
          </div>
          <div className="text-[10px] font-medium text-slate-600 bg-white/4 border border-white/6 px-2 py-0.5 rounded-full">
            {selectedConversation ? messages.length : 0} messages
          </div>
        </div>
      )}
    </>
  );
}

export default ChatNav;
