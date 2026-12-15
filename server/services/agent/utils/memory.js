import { getModel } from '../config/llmModels.js';
import { contentToText, truncate } from './text.js';
import { messageText } from './work.js';

/**
 * Conversation memory.
 *
 * Models only see a window of recent messages. Without help, everything older
 * silently disappears. This module keeps the recent window verbatim and folds
 * everything older into a short rolling summary that is pinned to the top of
 * the history, so facts, decisions and earlier deliverables survive long chats.
 *
 * Every message is also "digested": its text plus a note for each file or
 * image it produced (see utils/work.js).
 */

/** Conversations up to this many messages are passed through untouched. */
export const SUMMARIZE_ABOVE = 20;
/** When summarising, this many of the newest messages are kept word for word. */
export const KEEP_RECENT = 14;

const TRANSCRIPT_LINE_CHARS = 700;
const TRANSCRIPT_MAX_CHARS = 24_000;
const SUMMARY_MAX_CHARS = 2_500;
const CACHE_LIMIT = 500;

/** conversationId -> { upToId, summary }: lets a summary grow instead of being rebuilt. */
const cache = new Map();

export const clearMemoryCache = () => cache.clear();

const remember = (conversationId, entry) => {
  cache.delete(conversationId);
  cache.set(conversationId, entry);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
};

const transcript = (messages) =>
  messages
    .map((message) => `${message.role}: ${truncate(message.content ?? '', TRANSCRIPT_LINE_CHARS)}`)
    .join('\n')
    .slice(-TRANSCRIPT_MAX_CHARS);

const SUMMARY_PROMPT = ({
  previous,
  newer,
}) => `You maintain the memory of a long conversation between a user and an AI assistant.
${previous ? `\nCurrent memory:\n${previous}\n\nNew messages to fold into it:\n` : '\nMessages to remember:\n'}${transcript(newer)}

Write the updated memory as short plain-text bullet points, at most 250 words. Keep:
- facts the user shared about themselves, their work, preferences and constraints
- requirements, decisions and corrections they gave
- every file, project, diagram, PDF, deck or image that was produced, and what it covers
- tasks still open
Drop greetings and small talk. Never invent anything. Reply with the bullet points only.`;

/** Used when the model is unavailable: the user's earlier requests, trimmed. */
const fallbackSummary = (older) =>
  older
    .filter((message) => message.role === 'user')
    .slice(-12)
    .map(
      (message) =>
        `- The user asked: ${truncate((message.content ?? '').replace(/\s+/g, ' '), 140)}`,
    )
    .join('\n');

const summarise = async ({ conversationId, older, config }) => {
  const upToId = String(older.at(-1)?._id ?? older.length);
  const cached = cache.get(conversationId);
  if (cached?.upToId === upToId) return cached.summary;

  // Grow an existing summary when the new "older" set extends the one it covered.
  const covered = cached ? older.findIndex((message) => String(message._id) === cached.upToId) : -1;
  const previous = covered >= 0 ? cached.summary : '';
  const newer = covered >= 0 ? older.slice(covered + 1) : older;

  let summary;
  try {
    const llm = await getModel('router', config);
    const response = await llm.invoke(SUMMARY_PROMPT({ previous, newer }));
    summary = truncate(contentToText(response.content).trim(), SUMMARY_MAX_CHARS);
  } catch {
    summary = '';
  }
  if (!summary) summary = fallbackSummary(older);
  if (conversationId && summary) remember(conversationId, { upToId, summary });
  return summary;
};

/**
 * Returns the history an agent should read: digested messages, with older ones
 * replaced by a pinned summary once the conversation is long.
 */
export const buildMemory = async ({ messages = [], conversationId, config } = {}) => {
  const digested = messages.map((message) => ({ ...message, content: messageText(message) }));
  if (digested.length <= SUMMARIZE_ABOVE) return digested;

  const older = digested.slice(0, -KEEP_RECENT);
  const recent = digested.slice(-KEEP_RECENT);
  const summary = await summarise({ conversationId, older, config });
  if (!summary) return recent;

  return [
    {
      role: 'user',
      pinned: true,
      content: `(Context for you, not a request.) Summary of our earlier conversation:\n${summary}`,
    },
    { role: 'assistant', pinned: true, content: 'Understood. I will use that context.' },
    ...recent,
  ];
};
