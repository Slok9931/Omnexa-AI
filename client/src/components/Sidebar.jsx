import { React, useState, useEffect } from "react";
import { PenSquare } from "lucide-react";
import { getConversations } from "../features/getConversations";
import { useDispatch } from "react-redux";
import { setConversations } from "../redux/conversationSlice";
import { createConversation } from "../features/createConversation";

function Sidebar() {
  const [collapsed, setCollapsed] = useState(false);
  const dispatch = useDispatch();
  useEffect(() => {
    const getConv = async () => {
      const conversations = await getConversations();
      dispatch(setConversations(conversations));
    };
    getConv();
  }, []);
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
            <button className="w-full flex items-center justify-center gap-2 text-sm font-medium text-white bg-linear-to-br from-indigo-500 to-violet-700 rounded-xl py-2.5 border-none cursor-pointer hover:opacity-90 transition-opacity duration-150" onClick={() => createConversation()}>
                <PenSquare size={20} />
                New Chat
            </button>
        </div>
      </div>
    </div>
  );
}

export default Sidebar;
