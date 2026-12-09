import { API_URL, notifyUnauthorized } from "../utils/axios";
import { ApiError } from "../utils/apiError";
import { createSSEParser } from "../utils/sse";

const readErrorResponse = async (response) => {
  const body = await response.json().catch(() => ({}));
  const retryAfter = Number(response.headers.get("retry-after")) || body.details?.retryAfterSeconds;
  if (response.status === 401) notifyUnauthorized();
  return new ApiError(body.message || `Request failed (${response.status})`, {
    status: response.status,
    code: body.code,
    retryAfter,
  });
};

/**
 * Sends a chat turn and reports Server-Sent Events as they arrive.
 *
 * Resolves when the stream ends. Rejects with an ApiError for HTTP failures
 * (bad conversation, rate limit, ...) before the stream starts; failures that
 * happen mid-stream arrive as an `error` event instead. Aborting via `signal`
 * rejects with an AbortError, which callers treat as "the user pressed Stop".
 *
 * @param {object} payload   { conversationId, prompt?, agent, regenerate?, attachments? }
 * @param {object} options
 * @param {(event: {event: string, data: any}) => void} options.onEvent
 * @param {AbortSignal} options.signal
 */
export const streamMessage = async (payload, { onEvent, signal }) => {
  let response;
  try {
    response = await fetch(`${API_URL}/agent/chat/stream`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new ApiError("Cannot reach the server. Check your connection and try again.", { code: "NETWORK" });
  }

  if (!response.ok) throw await readErrorResponse(response);
  if (!response.body) throw new ApiError("Streaming is not supported by this browser.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parser = createSSEParser(onEvent);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parser.push(decoder.decode(value, { stream: true }));
  }
};
