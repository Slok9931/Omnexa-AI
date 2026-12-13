import { BookOpen, Download, Menu, MessageSquare, Search } from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import { useExportConversation } from "../hooks/useExportConversation";
import { setPaletteOpen, setSidebarOpen } from "../redux/uiSlice";

const navButton =
  "flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/8 hover:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:cursor-not-allowed disabled:opacity-40";

function ChatNav() {
  const dispatch = useDispatch();
  const exportConversation = useExportConversation();
  const { selectedConversation } = useSelector((state) => state.conversation);
  const { messages } = useSelector((state) => state.message);

  return (
    <header className="relative flex h-16 shrink-0 items-center gap-2.5 bg-[#0d0f14] px-3 md:px-5">
      <button type="button" aria-label="Open sidebar" onClick={() => dispatch(setSidebarOpen(true))} className={`${navButton} lg:hidden`}>
        <Menu size={20} />
      </button>

      {/* Narrow screens get the brand here, centred, instead of on the new-chat screen. */}
      {!selectedConversation && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 sm:hidden">
          <img src="/Logo.png" alt="" className="h-7 w-7" />
          <img src="/Name.png" alt="Omnexa AI" className="h-5 w-auto" />
        </div>
      )}

      {selectedConversation && (
        <>
          <div className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-indigo-500/20 bg-indigo-500/10 sm:flex">
            <MessageSquare size={16} className="text-indigo-400" aria-hidden="true" />
          </div>
          <h1 className="min-w-0 truncate text-[16px] font-medium tracking-tight text-slate-100">{selectedConversation.title}</h1>
          <span className="hidden shrink-0 rounded-full border border-white/6 bg-white/4 px-2 py-0.5 text-[10px] font-medium text-slate-500 sm:inline">
            {messages.length} {messages.length === 1 ? "message" : "messages"}
          </span>
        </>
      )}

      <div className="ml-auto flex items-center gap-1">
        <a href="/docs" aria-label="System design documentation" title="System design documentation" className={navButton}>
          <BookOpen size={17} />
        </a>
        <button
          type="button"
          aria-label="Search and commands"
          title="Search and commands (Ctrl+K)"
          onClick={() => dispatch(setPaletteOpen(true))}
          className={navButton}
        >
          <Search size={18} />
        </button>
        {selectedConversation && (
          <button
            type="button"
            aria-label="Export conversation as Markdown"
            title="Export as Markdown"
            disabled={messages.length === 0}
            onClick={() => exportConversation(selectedConversation._id)}
            className={navButton}
          >
            <Download size={18} />
          </button>
        )}
      </div>
    </header>
  );
}

export default ChatNav;
