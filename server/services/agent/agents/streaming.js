import { contentToText } from '../utils/text.js';
import { AppError } from '../../../shared/errors.js';

/**
 * Streams a chat completion, emitting each text delta as a `token` event.
 * If the client aborts, the text produced so far is returned (not thrown) so
 * the partial answer can be kept in the conversation.
 */
export const streamAnswer = async ({ llm, messages, emit, signal }) => {
  let text = '';
  try {
    const stream = await llm.stream(messages, { signal });
    for await (const chunk of stream) {
      const piece = contentToText(chunk.content);
      if (!piece) continue;
      text += piece;
      emit('token', { text: piece });
    }
  } catch (error) {
    if (signal?.aborted) return { text, aborted: true };
    throw error;
  }
  if (!text.trim()) {
    throw new AppError(502, 'The model returned an empty response. Please try again.', {
      code: 'EMPTY_MODEL_OUTPUT',
    });
  }
  return { text, aborted: false };
};
