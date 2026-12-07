import { React, useEffect } from "react";
import ChatNav from "./ChatNav";
import ChatMessage from "./ChatMessage";
import ChatInput from "./ChatInput";
import { useDispatch, useSelector } from "react-redux";
import { getMessages } from "../features/getMessages";
import { setMessages } from "../redux/messageSlice";

function Chat() {
  const { selectedConversation } = useSelector((state) => state.conversation);
  const dispatch = useDispatch();
  useEffect(() => {
    const getMes = async () => {
      if (selectedConversation) {
        const data = await getMessages(selectedConversation?._id);
        dispatch(setMessages(data));
      }
    };
    getMes();
  }, [selectedConversation]);
  return (
    <div className="flex-1 flex flex-col">
      <ChatNav />
      <ChatMessage />
      <ChatInput />
    </div>
  );
}

export default Chat;
