import { useEffect, useState } from "react";
import { useDispatch, useSelector, useStore } from "react-redux";
import ChatNav from "./ChatNav";
import ChatMessage from "./ChatMessage";
import ChatInput from "./ChatInput";
import { getMessages } from "../features/messages";
import { listDocuments } from "../features/documents";
import { resetDocuments, setDocuments } from "../redux/documentSlice";
import { stopStreaming } from "../hooks/useChatStream";
import { endStream, openArtifact, setArtifacts, setLoadedFor, setMessages } from "../redux/messageSlice";
import { pushToast } from "../redux/uiSlice";
import { toApiError } from "../utils/apiError";
import InfinityLoader from "./InfinityLoader";

function Chat() {
  const dispatch = useDispatch();
  const store = useStore();
  const selectedConversationId = useSelector((state) => state.conversation.selectedConversation?._id);
  const loadedFor = useSelector((state) => state.message.loadedFor);
  // Which conversation's fetch has already settled. The spinner is derived from
  // that instead of being flipped inside the effect, so it can never outlive the
  // request and the effect never writes state during its own body.
  const [settledFor, setSettledFor] = useState(null);
  const loadingMessages =
    Boolean(selectedConversationId) &&
    loadedFor !== selectedConversationId &&
    settledFor !== selectedConversationId;

  useEffect(() => {
    // A conversation that was just created by sending a message is already
    // "loaded" (its messages are live in the store); reloading would wipe them.
    if (selectedConversationId && store.getState().message.loadedFor === selectedConversationId) {
      return undefined;
    }

    stopStreaming();
    dispatch(endStream());
    dispatch(setMessages([]));
    dispatch(setArtifacts([]));
    dispatch(setLoadedFor(null));
    dispatch(resetDocuments());
    if (!selectedConversationId) return undefined;

    let cancelled = false;
    getMessages(selectedConversationId)
      .then((data) => {
        if (cancelled) return;
        dispatch(setMessages(data));
        dispatch(setLoadedFor(selectedConversationId));
        const artifacts = data.flatMap((message) => message.artifacts || []);
        dispatch(setArtifacts(artifacts));
        if (artifacts.length > 0) dispatch(openArtifact(artifacts.at(-1).id));
      })
      .catch((error) => !cancelled && dispatch(pushToast({ type: "error", message: toApiError(error).message })))
      .finally(() => {
        if (!cancelled) setSettledFor(selectedConversationId);
      });

    // PDFs are optional extras: if listing fails the chat itself still works.
    listDocuments(selectedConversationId)
      .then((data) => !cancelled && dispatch(setDocuments(data)))
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [selectedConversationId, dispatch, store]);

  return (
    <div className="flex h-full flex-1 flex-col">
      <ChatNav />
      {loadingMessages ? <div className="flex min-h-0 flex-1 items-center justify-center"><InfinityLoader label="Opening your conversation…" centered /></div> : <ChatMessage />}
      <ChatInput />
    </div>
  );
}

export default Chat;
