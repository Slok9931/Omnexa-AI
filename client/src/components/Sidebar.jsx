import { React, useState, useEffect } from "react";
import { LogOut, MessageSquare, PenSquare, User } from "lucide-react";
import { getConversations } from "../features/getConversations";
import { useDispatch, useSelector } from "react-redux";
import {
  setConversations,
  addConversation,
  setSelectedConversation,
} from "../redux/conversationSlice";
import { createConversation } from "../features/createConversation";
import { logOut } from "../features/logOut";
import { setUser } from "../redux/userSlice";

function Sidebar() {
  const [collapsed, setCollapsed] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const dispatch = useDispatch();
  const { conversations, selectedConversation } = useSelector(
    (state) => state.conversation,
  );
  const { user } = useSelector((state) => state.user);
  useEffect(() => {
    const getConv = async () => {
      const conversations = await getConversations();
      dispatch(setConversations(conversations));
    };
    getConv();
  }, []);
  const createConv = async () => {
    const newConversation = await createConversation();
    if (newConversation) {
      dispatch(addConversation(newConversation));
    }
  };
  return (
    <div className="fixed lg:static inset-y-0 left-0 z-50 w-76 h-screen shrink-0 bg-[#0d0f14] border-r border-white/8">
      <div className="flex flex-col h-full">
        <div className="flex items-center gap-2.5 p-4 border-b border-white/8">
          <div className="hidden lg:flex items-center justify-around rounded-lg gap-2">
            <img
              src="/Logo.png"
              alt="Omnexa AI Logo"
              className="w-7 h-7 cursor-pointer"
              onClick={() => setCollapsed(!collapsed)}
            />
            <img src="/Name.png" alt="Omnexa AI Logo" className="h-10" />
            {/* <button className="flex items-center justify-center rounded-lg cursor-pointer w-7 h-7 text-slate-500 hover:text-slate-200 hover:bg-white/5 transitions-color duration-150 bg-transparent border-none">
              <PenSquare size={20} />
            </button> */}
          </div>
        </div>
        <div className="px-4 pt-4 pb-1">
          <button
            className="w-full flex items-center justify-center gap-2 text-sm font-medium text-white bg-linear-to-br from-indigo-500 to-violet-700 rounded-xl py-2.5 border-none cursor-pointer hover:opacity-90 transition-opacity duration-150"
            onClick={createConv}
          >
            <PenSquare size={20} />
            New Chat
          </button>
        </div>
        {conversations.length == 0 ? (
          <div className="px-5 pt-4 pb-1.5 text-[10.5px] font-semibold uppercase tracking-widest text-slate-400">
            No conversations yet
          </div>
        ) : (
          <div className="px-5 pt-4 pb-1.5 text-[10.5px] font-semibold uppercase tracking-widest text-slate-400">
            Recents
          </div>
        )}
        <div className="flex-1 overflow-y-auto px-2.5 pb-2 scrollbar-none [&::-webkit-scrollbar]:hidden">
          {conversations.map((conversation) => (
            <div
              key={conversation._id}
              className={`flex items-center gap-2.5 px-3 py-1.5 mb-1.5 rounded-[10px] border cursor-pointer transition-colors duration-150 ${
                selectedConversation?._id === conversation?._id
                  ? "bg-indigo-500/10 border-indigo-500/18"
                  : "bg-transparent border-transparent hover:bg-white/5"
              }`}
              onClick={() => dispatch(setSelectedConversation(conversation))}
            >
              <div className={`flex items-center justify-center shrink-0 w-7 h-7 rounded-lg ${
                selectedConversation?._id === conversation?._id
                  ? "text-indigo-400 bg-indigo-500/15"
                  : "text-slate-500 bg-white/5"
              }`}>
                <MessageSquare size={16} />
              </div>
              <span className={`text-[13px] font-medium truncate ${selectedConversation?._id === conversation?._id ? "text-slate-100" : "text-slate-300"}`}>{conversation.title}</span>
            </div>
          ))}
        </div>
        <div className="mx-2.5 h-px bg-white/6"></div>
        <div className="p-3.5">
          {user && (
            <div className="flex items-center gap-3">
              {(user?.avatar || !avatarError) ? <img
                src={user?.avatar}
                alt="User Avatar"
                className="w-9 h-9 rounded-full"
                onError={() => setAvatarError(true)}
              /> : (<User size={32} className="text-slate-400" />)}
              <div className="flex flex-col">
                <span className="text-sm font-medium text-slate-100">
                  {user?.name || "User"}
                </span>
                <span className="text-xs text-slate-400">{user?.email || "user@example.com"}</span>
              </div>
            </div>
          )}
        </div>
        <div className="w-[90%] m-2 mx-4 flex items-center justify-center gap-2 text-sm font-medium text-white bg-red-500/50 rounded-xl py-2.5 border-none cursor-pointer hover:opacity-90 transition-opacity duration-150" onClick={() => {
            logOut();
            dispatch(setUser(null));
            dispatch(setConversations([]));
            dispatch(setSelectedConversation(null));
        }}>
            <LogOut size={20} />
            Logout
        </div>
      </div>
    </div>
  );
}

export default Sidebar;
