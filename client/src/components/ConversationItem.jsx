import { useEffect, useRef, useState } from "react";
import { MessageSquare, Pencil, Pin, PinOff, Trash2 } from "lucide-react";

const iconButton =
  "flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-white/10 hover:text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400";

/** One sidebar row: select, and (on hover/focus) pin, rename inline, delete. */
function ConversationItem({ conversation, selected, collapsed, onSelect, onRename, onTogglePin, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(conversation.title);
  const inputRef = useRef(null);

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const startEditing = () => {
    setDraft(conversation.title);
    setEditing(true);
  };

  const commit = () => {
    setEditing(false);
    const title = draft.trim();
    if (title && title !== conversation.title) onRename(title);
  };

  const iconClass = selected ? "bg-indigo-500/15 text-indigo-400" : "bg-white/5 text-slate-500";
  const icon = (
    <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${iconClass}`}>
      {conversation.pinned ? <Pin size={14} aria-hidden="true" /> : <MessageSquare size={16} aria-hidden="true" />}
    </div>
  );

  if (collapsed) {
    return (
      <button type="button" title={conversation.title} aria-label={conversation.title} onClick={onSelect} className="mb-1.5 flex w-full cursor-pointer justify-center rounded-[10px] border border-transparent bg-transparent py-1.5 hover:bg-white/5">
        {icon}
      </button>
    );
  }

  return (
    <div
      className={`group relative mb-1 flex items-center gap-2.5 rounded-[10px] border px-3 py-1.5 transition-colors duration-150 ${selected ? "border-indigo-500/18 bg-indigo-500/10" : "border-transparent hover:bg-white/5"}`}
    >
      {icon}
      {editing ? (
        <input
          ref={inputRef}
          aria-label="Conversation title"
          value={draft}
          maxLength={120}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
            if (event.key === "Escape") setEditing(false);
          }}
          className="min-w-0 flex-1 rounded border border-indigo-400/40 bg-black/30 px-1.5 py-0.5 text-[13px] text-slate-100 outline-none"
        />
      ) : (
        <>
          <button
            type="button"
            onClick={onSelect}
            onDoubleClick={startEditing}
            aria-current={selected ? "true" : undefined}
            className={`min-w-0 flex-1 truncate cursor-pointer line-clamp-2 bg-transparent text-left text-[13px] font-medium focus:outline-none focus-visible:underline lg:group-hover:pr-20 lg:group-hover:line-clamp-1 lg:group-focus-within:pr-20 lg:group-focus-within:line-clamp-1 ${selected ? "text-slate-100" : "text-slate-300"}`}
          >
            {conversation.title}
          </button>
          <div className="flex shrink-0 items-center gap-0.5 lg:absolute lg:right-3 lg:top-1/2 lg:-translate-y-1/2 lg:opacity-0 lg:transition-opacity lg:group-focus-within:opacity-100 lg:group-hover:opacity-100">
            <button type="button" aria-label={conversation.pinned ? "Unpin conversation" : "Pin conversation"} title={conversation.pinned ? "Unpin" : "Pin"} onClick={onTogglePin} className={iconButton}>
              {conversation.pinned ? <PinOff size={13} /> : <Pin size={13} />}
            </button>
            <button type="button" aria-label="Rename conversation" title="Rename" onClick={startEditing} className={iconButton}>
              <Pencil size={13} />
            </button>
            <button type="button" aria-label="Delete conversation" title="Delete" onClick={onDelete} className={`${iconButton} hover:text-red-300`}>
              <Trash2 size={13} />
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export default ConversationItem;
