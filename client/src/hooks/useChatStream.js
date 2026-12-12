import { useCallback } from "react";
import { useDispatch, useStore } from "react-redux";
import { streamMessage } from "../features/streamMessage";
import { createConversation } from "../features/conversations";
import { getMessages } from "../features/messages";
import {
  addConversation,
  CONTEXT_LOCKS_STORAGE_KEY,
  lockConversationContext,
  setConversationTitle,
  setSelectedConversation,
  touchConversation,
} from "../redux/conversationSlice";
import {
  addMessage,
  appendStreamText,
  clearStreamError,
  endStream,
  failStream,
  openArtifact,
  removeMessage,
  removeTrailingAssistantMessages,
  setArtifacts,
  setLoadedFor,
  setMessages,
  setStreamAgent,
  setStreamSources,
  setStreamStatus,
  startStream,
} from "../redux/messageSlice";
import { pushToast } from "../redux/uiSlice";
import { toApiError } from "../utils/apiError";

// One reply streams at a time, app-wide, so the controller lives at module
// level: the Stop button, conversation switches and the hook all reach it.
let activeController = null;
let lastFailure = null;

export const stopStreaming = () => activeController?.abort();

const localId = () => `local-${crypto.randomUUID()}`;

/**
 * Owns the send / stream / stop / regenerate / retry lifecycle of a chat turn.
 * Components only call `send`, `regenerate`, `retry` and `stop`.
 */
export function useChatStream() {
  const dispatch = useDispatch();
  const store = useStore();
  const lockContext = useCallback((conversationId) => {
    dispatch(lockConversationContext(conversationId));
    try {
      const ids = JSON.parse(window.localStorage.getItem(CONTEXT_LOCKS_STORAGE_KEY) ?? "[]");
      if (!ids.includes(conversationId)) {
        window.localStorage.setItem(CONTEXT_LOCKS_STORAGE_KEY, JSON.stringify([...ids, conversationId]));
      }
    } catch {
      // The in-memory lock still works when browser storage is unavailable.
    }
  }, [dispatch]);

  const run = useCallback(
    async ({ conversation, payload, userMessageId }) => {
      if (store.getState().conversation.contextLockedIds.includes(conversation?._id)) return;
      const controller = new AbortController();
      activeController = controller;
      lastFailure = null;
      dispatch(startStream({ agent: payload.agent === "auto" ? null : payload.agent }));

      // Tokens arrive far faster than React should render; batch them per frame.
      let queued = "";
      let frame = null;
      const flush = () => {
        frame = null;
        if (queued) dispatch(appendStreamText(queued));
        queued = "";
      };
      const enqueue = (text) => {
        queued += text;
        frame ??= requestAnimationFrame(flush);
      };

      let finished = false;
      let streamStarted = false;
      let failure = null;
      let failureCode = null;

      const onEvent = ({ event, data }) => {
        streamStarted = true;
        switch (event) {
          case "meta":
            dispatch(setStreamAgent(data.agent));
            break;
          case "status":
            dispatch(setStreamStatus(data.message));
            break;
          case "sources":
            dispatch(setStreamSources(data.sources));
            break;
          case "token":
            enqueue(data.text);
            break;
          case "done": {
            cancelAnimationFrame(frame);
            queued = "";
            finished = true;
            dispatch(addMessage(data.message));
            dispatch(endStream());
            dispatch(touchConversation(conversation._id));
            const artifacts = data.message.artifacts ?? [];
            if (artifacts.length) {
              dispatch(setArtifacts(artifacts));
              dispatch(openArtifact(artifacts.at(-1).id));
            }
            break;
          }
          case "title":
            dispatch(setConversationTitle({ id: conversation._id, title: data.title }));
            break;
          case "error":
            failureCode = data.code ?? null;
            if (failureCode === "AI_CONTEXT_LIMIT") {
              lockContext(conversation._id);
              failure = data.message;
            } else {
              failure = failureCode === "AI_RATE_LIMITED"
                ? data.retryAfterSeconds
                  ? `The AI service is at its token rate limit. Please try again in about ${data.retryAfterSeconds} seconds.`
                  : "The AI service is at its token rate limit. Please wait a moment and try again."
                : data.message;
            }
            break;
          default:
        }
      };

      try {
        await streamMessage(payload, { onEvent, signal: controller.signal });
        if (!finished && !failure) failure = "The connection was interrupted before the reply finished.";
      } catch (error) {
        if (error.name === "AbortError") {
          flush();
          cancelAnimationFrame(frame);
          const { text, agent, sources } = store.getState().message.stream;
          if (text.trim()) {
            dispatch(addMessage({ _id: localId(), role: "assistant", content: text, agent, sources, partial: true }));
          }
          dispatch(endStream());
          // The server kept the partial answer; pick up the real ids shortly.
          setTimeout(async () => {
            const state = store.getState();
            if (state.message.stream.active || state.conversation.selectedConversation?._id !== conversation._id) return;
            try {
              dispatch(setMessages(await getMessages(conversation._id)));
            } catch {
              /* the local copy is still correct */
            }
          }, 800);
          return;
        }
        const apiError = toApiError(error);
        failureCode = apiError.code ?? null;
        if (failureCode === "AI_CONTEXT_LIMIT") lockContext(conversation._id);
        failure = apiError.retryAfter ? `${apiError.message} (try again in ${apiError.retryAfter}s)` : apiError.message;
        // A request rejected before streaming began never reached the model.
        if (!streamStarted && failureCode !== "AI_CONTEXT_LIMIT") lastFailure = { payload, userMessageId, saved: false, conversation };
      } finally {
        if (activeController === controller) activeController = null;
      }

      if (failure) {
        flush();
        if (failureCode === "AI_CONTEXT_LIMIT") lastFailure = null;
        else lastFailure ??= { payload, userMessageId, saved: true, conversation };
        dispatch(failStream({ message: failure, code: failureCode }));
        dispatch(pushToast({ type: "error", message: failure }));
      }
    },
    [dispatch, store, lockContext],
  );

  /**
   * Returns the open conversation, creating one first when the user has not
   * started any yet (sending a message or uploading a PDF both need one).
   * Resolves to null, after showing a toast, if creation fails.
   */
  const ensureConversation = useCallback(async () => {
    const existing = store.getState().conversation.selectedConversation;
    if (existing?._id && store.getState().conversation.contextLockedIds.includes(existing._id)) return null;
    if (existing?._id) return existing;

    let conversation;
    try {
      conversation = await createConversation();
    } catch (error) {
      dispatch(pushToast({ type: "error", message: toApiError(error).message }));
      return null;
    }
    // Mark the new conversation as loaded so selecting it does not trigger a reload.
    dispatch(setMessages([]));
    dispatch(setArtifacts([]));
    dispatch(setLoadedFor(conversation._id));
    dispatch(addConversation(conversation));
    dispatch(setSelectedConversation(conversation));
    return conversation;
  }, [dispatch, store]);

  const send = useCallback(
    async ({ prompt, agent = "auto", attachments = [] }) => {
      if (store.getState().message.stream.active) return false;
      const selectedId = store.getState().conversation.selectedConversation?._id;
      if (store.getState().conversation.contextLockedIds.includes(selectedId)) return false;

      const conversation = await ensureConversation();
      if (!conversation) return false;

      const userMessageId = localId();
      dispatch(
        addMessage({
          _id: userMessageId,
          role: "user",
          content: prompt,
          attachments: attachments.map(({ name, size }) => ({ name, size })),
        }),
      );
      await run({
        conversation,
        userMessageId,
        payload: { conversationId: conversation._id, prompt, agent, attachments: attachments.map(({ name, content }) => ({ name, content })) },
      });
      return true;
    },
    [ensureConversation, run, store, dispatch],
  );

  const regenerate = useCallback(async () => {
    const state = store.getState();
    const conversation = state.conversation.selectedConversation;
    const last = state.message.messages.at(-1);
    if (!conversation?._id || state.conversation.contextLockedIds.includes(conversation._id) || state.message.stream.active || last?.role !== "assistant") return;

    dispatch(removeTrailingAssistantMessages());
    await run({
      conversation,
      payload: { conversationId: conversation._id, regenerate: true, agent: last.agent ?? "auto" },
    });
  }, [dispatch, run, store]);

  const retry = useCallback(async () => {
    const failed = lastFailure;
    if (!failed || store.getState().message.stream.active || store.getState().conversation.contextLockedIds.includes(failed.conversation?._id)) return;
    dispatch(clearStreamError());

    if (failed.saved) {
      await run({
        conversation: failed.conversation,
        payload: { conversationId: failed.conversation._id, regenerate: true, agent: failed.payload.agent },
      });
    } else {
      // The server never saw the message: replace the optimistic copy and send it again.
      dispatch(removeMessage(failed.userMessageId));
      const { prompt, agent, attachments } = failed.payload;
      await send({ prompt, agent, attachments });
    }
  }, [dispatch, run, send, store]);

  return { send, regenerate, retry, ensureConversation, stop: stopStreaming };
}
