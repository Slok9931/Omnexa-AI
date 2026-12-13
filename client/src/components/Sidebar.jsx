import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Gauge,
  LogOut,
  PenSquare,
  Search,
  Settings,
  User,
  X,
} from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import ConversationItem from "./ConversationItem";
import ConfirmDialog from "./ConfirmDialog";
import {
  deleteConversation,
  getConversations,
  updateConversation,
} from "../features/conversations";
import { getDevAccess } from "../features/developer";
import { logOut } from "../features/session";
import {
  clearContextLocks,
  CONTEXT_LOCKS_STORAGE_KEY,
  patchConversation,
  removeConversation,
  setConversations,
  setSelectedConversation,
} from "../redux/conversationSlice";
import { setMessages } from "../redux/messageSlice";
import {
  pushToast,
  setDeveloperOpen,
  setSettingsOpen,
  setSidebarOpen,
  setUsageOpen,
} from "../redux/uiSlice";
import { clearUser } from "../redux/userSlice";
import { toApiError } from "../utils/apiError";
import { groupConversations } from "../utils/groupConversations";
import InfinityLoader from "./InfinityLoader";

const SEARCH_DEBOUNCE_MS = 300;

function Sidebar() {
  const dispatch = useDispatch();
  const { conversations, selectedConversation } = useSelector(
    (state) => state.conversation,
  );
  const { user } = useSelector((state) => state.user);
  const drawerOpen = useSelector((state) => state.ui.sidebarOpen);

  const [collapsed, setCollapsed] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState({ query: "", list: null });
  const [pendingDelete, setPendingDelete] = useState(null);
  const [isDeveloper, setIsDeveloper] = useState(false);
  // Both loading flags are derived from what has actually settled, so neither
  // effect below has to write state synchronously.
  const [loadedFor, setLoadedFor] = useState(null);
  const loadingConversations = Boolean(user?._id) && loadedFor !== user._id;

  const fail = (error) =>
    dispatch(pushToast({ type: "error", message: toApiError(error).message }));

  useEffect(() => {
    let cancelled = false;
    getConversations()
      .then((list) => !cancelled && dispatch(setConversations(list)))
      .catch((error) => !cancelled && fail(error))
      .finally(() => {
        if (!cancelled) setLoadedFor(user?._id ?? null);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?._id]);

  // The developer page is only offered to emails on the gateway's allow-list.
  useEffect(() => {
    let cancelled = false;
    getDevAccess()
      .then((allowed) => !cancelled && setIsDeveloper(allowed))
      .catch(() => !cancelled && setIsDeveloper(false));
    return () => {
      cancelled = true;
    };
  }, [user?._id]);

  // Server-side search (titles and message text), debounced.
  const trimmedQuery = query.trim();
  const results = trimmedQuery ? search.list : null;
  const searching = Boolean(trimmedQuery) && search.query !== trimmedQuery;

  useEffect(() => {
    if (!trimmedQuery) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      getConversations(trimmedQuery)
        .then((list) => !cancelled && setSearch({ query: trimmedQuery, list }))
        .catch((error) => {
          if (cancelled) return;
          fail(error);
          // Settle the query so the spinner stops; the list stays as it was.
          setSearch({ query: trimmedQuery, list: null });
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trimmedQuery]);

  const byId = useMemo(
    () =>
      new Map(
        conversations.map((conversation) => [conversation._id, conversation]),
      ),
    [conversations],
  );
  const visible = results
    ? results
        .filter((item) => byId.has(item._id))
        .map((item) => byId.get(item._id))
    : conversations;
  const groups = useMemo(
    () => (results ? [] : groupConversations(conversations)),
    [conversations, results],
  );

  const select = (conversation) => {
    dispatch(setSelectedConversation(conversation));
    dispatch(setSidebarOpen(false));
  };

  const startNewChat = () => {
    dispatch(setSelectedConversation(null));
    dispatch(setSidebarOpen(false));
  };

  const optimisticUpdate = async (conversation, changes) => {
    const previous = Object.fromEntries(
      Object.keys(changes).map((key) => [key, conversation[key]]),
    );
    dispatch(patchConversation({ id: conversation._id, ...changes }));
    try {
      await updateConversation(conversation._id, changes);
    } catch (error) {
      dispatch(patchConversation({ id: conversation._id, ...previous }));
      fail(error);
    }
  };

  const confirmDelete = async () => {
    const conversation = pendingDelete;
    setPendingDelete(null);
    try {
      await deleteConversation(conversation._id);
      dispatch(removeConversation(conversation._id));
      dispatch(
        pushToast({ type: "success", message: "Conversation deleted." }),
      );
    } catch (error) {
      fail(error);
    }
  };

  const signOut = () => {
    logOut();
    dispatch(clearContextLocks());
    try {
      window.localStorage.removeItem(CONTEXT_LOCKS_STORAGE_KEY);
    } catch {
      // The in-memory lock state has already been cleared.
    }
    dispatch(clearUser());
    dispatch(setConversations([]));
    dispatch(setSelectedConversation(null));
    dispatch(setMessages([]));
  };

  const renderItem = (conversation) => (
    <ConversationItem
      key={conversation._id}
      conversation={conversation}
      selected={selectedConversation?._id === conversation._id}
      collapsed={collapsed}
      onSelect={() => select(conversation)}
      onRename={(title) => optimisticUpdate(conversation, { title })}
      onTogglePin={() =>
        optimisticUpdate(conversation, { pinned: !conversation.pinned })
      }
      onDelete={() => setPendingDelete(conversation)}
    />
  );

  return (
    <>
      {drawerOpen && (
        <div
          aria-hidden="true"
          onClick={() => dispatch(setSidebarOpen(false))}
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
        />
      )}
      <aside
        aria-label="Conversations"
        className={`fixed inset-y-0 left-0 z-50 h-dvh w-72 shrink-0 border-r border-white/8 bg-[#0d0f14] transition-[width,transform] duration-200 lg:static lg:translate-x-0 ${collapsed ? "lg:w-16" : "lg:w-76"} ${drawerOpen ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="flex h-full flex-col">
          <div
            className={`flex items-center ${collapsed ? "lg:justify-center" : ""} gap-2.5 p-4`}
          >
            <button
              type="button"
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="shrink-0 cursor-pointer border-0 bg-transparent p-0"
              onClick={() => setCollapsed(!collapsed)}
            >
              <img src="/Logo.png" alt="Omnexa AI" className="h-7 w-7" />
            </button>
            {!collapsed && (
              <img src="/Name.png" alt="Omnexa AI" className="h-10" />
            )}
            <button
              type="button"
              aria-label="Close sidebar"
              onClick={() => dispatch(setSidebarOpen(false))}
              className="ml-auto cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-white/10 lg:hidden"
            >
              <X size={18} />
            </button>
          </div>

          <div className={`${collapsed ? "px-2" : "px-4"} pb-1 pt-2`}>
            <button
              type="button"
              aria-label="New chat"
              title="New chat (Ctrl+Shift+O)"
              className={`flex w-full cursor-pointer items-center justify-center ${collapsed ? "" : "gap-2"} rounded-xl border-none bg-linear-to-br from-indigo-500 to-violet-700 py-2.5 text-sm font-medium text-white transition-opacity duration-150 hover:opacity-90`}
              onClick={startNewChat}
            >
              <PenSquare size={20} />
              {!collapsed && "New Chat"}
            </button>
          </div>

          {!collapsed && (
            <div className="px-4 pt-3">
              <label className="relative block">
                <span className="sr-only">Search conversations</span>
                <Search
                  size={14}
                  aria-hidden="true"
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search chats"
                  className="w-full rounded-lg border border-white/7 bg-white/3 py-2 pl-8 pr-3 text-[13px] text-slate-200 outline-none transition-colors placeholder:text-slate-600 focus:border-indigo-400/40"
                />
              </label>
            </div>
          )}

          <nav className="flex-1 overflow-y-auto px-2.5 pb-2 pt-2 scrollbar-none [&::-webkit-scrollbar]:hidden">
            {searching ? (
              !collapsed && (
                <div className="px-2.5 py-4">
                  <InfinityLoader size="sm" label="Searching conversations…" />
                </div>
              )
            ) : loadingConversations &&
              conversations.length === 0 &&
              !trimmedQuery ? (
              !collapsed && (
                <div className="px-2.5 py-4">
                  <InfinityLoader size="sm" label="Loading your chats…" />
                </div>
              )
            ) : results ? (
              <>
                {!collapsed && (
                  <SectionLabel>
                    {visible.length
                      ? `${visible.length} result${visible.length === 1 ? "" : "s"}`
                      : "No matching chats"}
                  </SectionLabel>
                )}
                {visible.map(renderItem)}
              </>
            ) : conversations.length === 0 ? (
              !collapsed && <SectionLabel>No conversations yet</SectionLabel>
            ) : (
              groups.map((group) => (
                <section key={group.label}>
                  {!collapsed && <SectionLabel>{group.label}</SectionLabel>}
                  {group.items.map(renderItem)}
                </section>
              ))
            )}
          </nav>

          <div className="mx-2.5 h-px bg-white/6" />
          <div className={collapsed ? "p-3" : "p-3.5"}>
            {user && (
              <button
                type="button"
                onClick={() => dispatch(setSettingsOpen(true))}
                aria-label="Open settings"
                title="Settings"
                className={`flex w-full cursor-pointer items-center ${collapsed ? "justify-center" : "gap-3"} rounded-lg bg-transparent p-1 text-left transition-colors hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400`}
              >
                {user.avatar && !avatarError ? (
                  <img
                    src={user.avatar}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-9 w-9 rounded-full"
                    onError={() => setAvatarError(true)}
                  />
                ) : (
                  <User size={32} className="text-slate-400" />
                )}
                {!collapsed && (
                  <>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium text-slate-100">
                        {user.name || "User"}
                      </span>
                      <span className="truncate text-xs text-slate-400">
                        {user.email}
                      </span>
                    </span>
                    <Settings
                      size={16}
                      className="shrink-0 text-slate-500"
                      aria-hidden="true"
                    />
                  </>
                )}
              </button>
            )}
          </div>
          <div className={`${collapsed ? "flex flex-col mx-2" : "flex items-center justify-center mx-4 gap-2"}`}>
            <button
              type="button"
              aria-label="Usage"
              title="Usage"
              onClick={() => dispatch(setUsageOpen(true))}
              className={`w-full mb-2 flex cursor-pointer items-center justify-center ${collapsed ? "" : "gap-2"} rounded-xl border border-white/8 bg-transparent py-2.5 text-sm font-medium text-slate-300 transition-colors hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400`}
            >
              <BarChart3 size={20} />
              {!collapsed && "Usage"}
            </button>
            {isDeveloper && (
              <button
                type="button"
                aria-label="Developer"
                title="Developer"
                onClick={() => dispatch(setDeveloperOpen(true))}
                className={`w-full mb-2 flex cursor-pointer items-center justify-center ${collapsed ? "" : "gap-2"} rounded-xl border border-white/8 bg-transparent py-2.5 text-sm font-medium text-slate-300 transition-colors hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400`}
              >
                <Gauge size={20} />
                {!collapsed && "Developer"}
              </button>
            )}
          </div>
          <button
            type="button"
            aria-label="Logout"
            title="Logout"
            className={`${collapsed ? "mx-2" : "mx-4"} mb-3 flex cursor-pointer items-center justify-center ${collapsed ? "" : "gap-2"} rounded-xl border-none bg-red-500/50 py-2.5 text-sm font-medium text-white transition-opacity duration-150 hover:opacity-90`}
            onClick={signOut}
          >
            <LogOut size={20} />
            {!collapsed && "Logout"}
          </button>
        </div>
      </aside>

      {pendingDelete && (
        <ConfirmDialog
          title="Delete this conversation?"
          message={`"${pendingDelete.title}" and all of its messages will be permanently deleted.`}
          onConfirm={confirmDelete}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </>
  );
}

function SectionLabel({ children }) {
  return (
    <div className="px-2.5 pb-1.5 pt-3 text-[10.5px] font-semibold uppercase tracking-widest text-slate-400">
      {children}
    </div>
  );
}

export default Sidebar;
