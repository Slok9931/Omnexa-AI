import { useEffect, useRef } from "react";
import ChatNav from "./ChatNav";
import ChatMessage from "./ChatMessage";
import ChatInput from "./ChatInput";
import { useDispatch, useSelector } from "react-redux";
import { getMessages } from "../features/getMessages";
import { setMessages, setArtifacts, openArtifact } from "../redux/messageSlice";

function Chat() {
  const { selectedConversation } = useSelector((state) => state.conversation);
  const { localRevision } = useSelector((state) => state.message);
  const dispatch = useDispatch();
  const localRevisionRef = useRef(localRevision);
  localRevisionRef.current = localRevision;
  const selectedConversationId = selectedConversation?._id;

  useEffect(() => {
    let cancelled = false;
    dispatch(setMessages([]));
    dispatch(setArtifacts([]));

    const getMes = async () => {
      if (selectedConversationId) {
        const revisionAtRequest = localRevisionRef.current;
        const data = await getMessages(selectedConversationId);
        if (!cancelled && localRevisionRef.current === revisionAtRequest) {
          dispatch(setMessages(data));
          const artifacts = data.flatMap((message) => message.artifacts || []);
          dispatch(setArtifacts(artifacts));
          if (artifacts.length > 0) {
            dispatch(openArtifact(artifacts.at(-1).id));
          }
        }
      }
    };
    getMes();

    return () => {
      cancelled = true;
    };
  }, [selectedConversationId, dispatch]);
  return (
    <div className="flex-1 flex flex-col">
      <ChatNav />
      <ChatMessage />
      <ChatInput />
    </div>
  );
}

export default Chat;
