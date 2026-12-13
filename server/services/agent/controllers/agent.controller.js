import { z } from 'zod';
import { AGENT_CHOICES } from '../../../shared/agents.js';
import { normalizeError } from '../../../shared/http/errorHandler.js';
import { FAILURE_REPLY } from '../utils/failure.js';
import { createSSE } from '../utils/sse.js';

const MAX_ATTACHMENT_CHARS = 100_000;
const MAX_TOTAL_ATTACHMENT_CHARS = 200_000;

export const chatBodySchema = z
  .object({
    conversationId: z.string().regex(/^[a-f\d]{24}$/i, 'must be a valid id'),
    prompt: z.string().max(20_000).optional(),
    agent: z.enum(AGENT_CHOICES).default('auto'),
    regenerate: z.boolean().default(false),
    attachments: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(200),
          content: z.string().max(MAX_ATTACHMENT_CHARS),
        }),
      )
      .max(5)
      .default([]),
  })
  .refine((body) => body.regenerate || body.prompt?.trim(), {
    message: 'A prompt is required',
    path: ['prompt'],
  })
  .refine(
    (body) =>
      body.attachments.reduce((sum, file) => sum + file.content.length, 0) <=
      MAX_TOTAL_ATTACHMENT_CHARS,
    { message: 'Attachments are too large in total', path: ['attachments'] },
  );

export const createAgentController = ({ turns, logger }) => ({
  /** POST /chat: waits for the whole answer and returns JSON (original contract + sources). */
  chat: async (req, res) => {
    const turn = await turns.prepare({ userId: req.userId, body: req.valid.body });
    const result = await turns.execute(turn);
    const { message } = result;
    if (turn.isFirstTurn) turns.generateTitle(turn).catch(() => {});
    res.json({
      answer: message.content,
      images: message.images,
      artifacts: message.artifacts,
      sources: message.sources,
      message,
    });
  },

  /**
   * POST /chat/stream: Server-Sent Events.
   *   meta {agent} -> status {message}* -> sources {sources}? -> token {text}*
   *   -> title {title}? -> done {message}      (title may arrive at any point)
   *   (or `error {message, code}`)
   */
  stream: async (req, res) => {
    // Errors here (not found, bad request) are still plain JSON responses.
    const turn = await turns.prepare({ userId: req.userId, body: req.valid.body });

    const sse = createSSE(res);
    const abort = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) abort.abort();
    });
    sse.start();
    const titlePromise = turn.isFirstTurn
      ? turns
          .generateTitle(turn)
          .then((title) => {
            // Title generation runs alongside the answer. Publish it as soon
            // as it is ready instead of holding it until the answer finishes.
            if (title && !abort.signal.aborted) sse.send('title', { title });
            return title;
          })
          .catch((error) => {
            logger.warn({ err: error, requestId: req.id }, 'title generation failed');
            return null;
          })
      : null;

    try {
      const result = await turns.execute(turn, { emit: sse.send, signal: abort.signal });
      if (!result.aborted) {
        sse.send('done', { message: result.message });
      }
    } catch (error) {
      if (!abort.signal.aborted) {
        const normalized = normalizeError(error, { exposeInternals: false });
        const { message, code, status } = normalized;
        logger.error({ err: error, requestId: req.id }, 'agent turn failed');
        // A 4xx message is written for the user; a 5xx one is plumbing, so it stays in the log.
        const retryAfterSeconds = normalized.details?.retryAfterSeconds;
        sse.send('error', {
          message: status < 500 ? message : FAILURE_REPLY,
          code,
          status,
          ...(retryAfterSeconds && { retryAfterSeconds }),
        });
      }
    } finally {
      if (titlePromise) {
        await titlePromise;
      }
      sse.close();
    }
  },
});
