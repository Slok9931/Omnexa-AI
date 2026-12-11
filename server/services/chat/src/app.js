import express from 'express';
import { z } from 'zod';
import { createChatController } from './controllers/chat.controller.js';
import { validate } from '../../../shared/http/validate.js';
import { identifyUser, requireInternalKey } from '../../../shared/http/internalAuth.js';
import { errorHandler, notFoundHandler } from '../../../shared/http/errorHandler.js';
import { requestId, requestLogger } from '../../../shared/http/requestContext.js';
import { healthRouter } from '../../../shared/http/health.js';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'must be a valid id');
const text = (max) => z.string().max(max);

const artifact = z
  .object({
    id: z.number().optional(),
    type: z.string().max(40).optional(),
    title: text(500).optional(),
    format: z.string().max(20).optional(),
    url: z.string().url().optional(),
    // Readable copy of a generated PDF / deck, kept so later turns can edit or reuse it.
    source: text(60_000).optional(),
    files: z
      .array(z.object({ name: text(300), content: text(500_000) }))
      .max(60)
      .optional(),
  })
  .strict();

export const schemas = {
  listQuery: z.object({ q: z.string().trim().min(1).max(100).optional() }),
  idQuery: z.object({ id: objectId }),
  update: z
    .object({
      id: objectId,
      title: z.string().trim().min(1).max(120).optional(),
      pinned: z.boolean().optional(),
    })
    .refine(
      (body) => body.title !== undefined || body.pinned !== undefined,
      'Provide a title or pinned',
    ),
  idBody: z.object({ id: objectId }),
  saveMessage: z.object({
    conversationId: objectId,
    role: z.enum(['user', 'assistant']),
    content: text(200_000).min(1),
    images: z.array(z.string().url()).max(10).optional(),
    artifacts: z.array(artifact).max(20).optional(),
    sources: z
      .array(
        z.object({
          title: text(300).optional(),
          // Web sources have a link; PDF sources have a page instead.
          url: z.string().url().optional(),
          snippet: text(600).optional(),
          page: z.number().int().positive().optional(),
          documentId: z.string().max(64).optional(),
        }),
      )
      .max(20)
      .optional(),
    attachments: z
      .array(
        z.object({
          name: text(200).min(1),
          size: z.number().int().nonnegative().optional(),
          content: text(200_000).optional(),
        }),
      )
      .max(5)
      .optional(),
    agent: z.string().max(20).optional(),
  }),
  getMessages: z.object({
    conversationId: objectId,
    limit: z.number().int().min(1).max(500).optional(),
    includeAttachmentContent: z.boolean().optional(),
  }),
  deleteMessage: z.object({ conversationId: objectId, messageId: objectId }),
  feedback: z.object({
    conversationId: objectId,
    messageId: objectId,
    feedback: z.enum(['up', 'down']).nullable(),
  }),
};

export const createApp = ({ config, logger, models, onConversationDeleted, ready = {} }) => {
  const app = express();
  const chat = createChatController({ ...models, onConversationDeleted, logger });

  const routes = express
    .Router()
    .get('/create-conversation', chat.createConversation)
    .get('/get-conversations', validate({ query: schemas.listQuery }), chat.getConversations)
    .get('/export-conversation', validate({ query: schemas.idQuery }), chat.exportConversation)
    .post('/update-conversation', validate({ body: schemas.update }), chat.updateConversation)
    .post('/delete-conversation', validate({ body: schemas.idBody }), chat.deleteConversation)
    .post('/save-message', validate({ body: schemas.saveMessage }), chat.saveMessage)
    .post('/get-messages', validate({ body: schemas.getMessages }), chat.getMessages)
    .post('/delete-message', validate({ body: schemas.deleteMessage }), chat.deleteMessage)
    .post('/message-feedback', validate({ body: schemas.feedback }), chat.setFeedback);

  app.disable('x-powered-by');
  app.use(requestId(), requestLogger(logger), express.json({ limit: '5mb' }));
  app.use(healthRouter('chat', ready));
  app.get('/', (_req, res) => res.json({ message: 'Hello from the Chat service!' }));
  app.use(requireInternalKey(config.INTERNAL_API_KEY), identifyUser, routes);

  app.use(notFoundHandler);
  app.use(errorHandler(logger, { exposeInternals: config.NODE_ENV !== 'production' }));
  return app;
};
