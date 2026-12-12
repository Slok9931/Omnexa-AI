import { useEffect, useMemo, useRef, useState } from "react";
import { BarChart3, Download, MessageSquare, PenSquare, Search, Settings } from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import { useExportConversation } from "../hooks/useExportConversation";
import { setSelectedConversation } from "../redux/conversationSlice";
import { setPaletteOpen, setSettingsOpen, setUsageOpen } from "../redux/uiSlice";

const MAX_CONVERSATIONS = 8;

/** Ctrl/Cmd+K: jump to a conversation or run an action from the keyboard. */
function CommandPalette() {
  const dispatch = useDispatch();
  const exportConversation = useExportConversation();
  const { conversations, selectedConversation } = useSelector((state) => state.conversation);
  const messageCount = useSelector((state) => state.message.messages.length);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);

  const close = () => dispatch(setPaletteOpen(false));

  const items = useMemo(() => {
    const actions = [
      { id: "new", label: "New chat", icon: PenSquare, run: () => dispatch(setSelectedConversation(null)) },
      { id: "settings", label: "Open settings", icon: Settings, run: () => dispatch(setSettingsOpen(true)) },
      { id: "usage", label: "View usage", icon: BarChart3, run: () => dispatch(setUsageOpen(true)) },
      ...(selectedConversation && messageCount > 0
        ? [{ id: "export", label: "Export this conversation as Markdown", icon: Download, run: () => exportConversation(selectedConversation._id) }]
        : []),
    ];
    const needle = query.trim().toLowerCase();
    const matches = (text) => text.toLowerCase().includes(needle);
    return [
      ...actions.filter((action) => matches(action.label)),
      ...conversations
        .filter((conversation) => matches(conversation.title))
        .slice(0, MAX_CONVERSATIONS)
        .map((conversation) => ({
          id: conversation._id,
          label: conversation.title,
          icon: MessageSquare,
          hint: "Conversation",
          run: () => dispatch(setSelectedConversation(conversation)),
        })),
    ];
  }, [query, conversations, selectedConversation, messageCount, dispatch, exportConversation]);

  useEffect(() => inputRef.current?.focus(), []);

  const choose = (item) => {
    close();
    item?.run();
  };

  const onKeyDown = (event) => {
    if (event.key === "Escape") close();
    else if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(index + 1, items.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(items[active]);
    }
  };

  return (
    <div role="presentation" onClick={close} className="fixed inset-0 z-85 flex items-start justify-center bg-black/60 p-4 pt-[15vh] backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-white/8 bg-[#13151c] shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-white/8 px-4">
          <Search size={16} className="shrink-0 text-slate-500" aria-hidden="true" />
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items[active] ? `palette-${items[active].id}` : undefined}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="Search chats or type a command…"
            className="w-full bg-transparent py-3.5 text-sm text-slate-100 outline-none placeholder:text-slate-600"
          />
          <kbd className="shrink-0 rounded border border-white/10 px-1.5 py-0.5 text-[10px] text-slate-500">Esc</kbd>
        </div>
        <ul id="palette-list" role="listbox" className="max-h-80 overflow-y-auto p-2">
          {items.length === 0 && <li className="px-3 py-6 text-center text-sm text-slate-500">Nothing found</li>}
          {items.map((item, index) => (
            <li key={item.id} id={`palette-${item.id}`} role="option" aria-selected={index === active}>
              <button
                type="button"
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(item)}
                className={`flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors ${index === active ? "bg-indigo-500/15 text-slate-100" : "text-slate-300"}`}
              >
                <item.icon size={16} className="shrink-0 text-slate-500" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.hint && <span className="shrink-0 text-[11px] text-slate-600">{item.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default CommandPalette;
