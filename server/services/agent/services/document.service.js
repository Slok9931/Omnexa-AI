import { AppError, badRequest } from '../../../shared/errors.js';
import { chunkPages, extractPdfPages } from '../rag/pdf.js';

const NOT_CONFIGURED = () =>
  new AppError(
    503,
    'PDF Q&A is not configured on this server (set GOOGLE_API_KEY and MONGODB_URI).',
    {
      code: 'RAG_NOT_CONFIGURED',
    },
  );

/**
 * PDF documents attached to a conversation: upload (parse, chunk, embed,
 * store), list and delete. `store` is null when MongoDB or the embedding key is
 * not configured; the feature then reports itself as disabled instead of
 * breaking the rest of the app.
 */
export const createDocumentService = ({ store, chatClient, limits }) => {
  const requireStore = () => {
    if (!store) throw NOT_CONFIGURED();
    return store;
  };

  return {
    enabled: Boolean(store),
    limits,

    async upload({ userId, conversationId, file }) {
      const documents = requireStore();
      // The received bytes decide whether the file is empty. The browser's own
      // size can lag behind the file it hands over, so this is the first point
      // where "empty" is a fact rather than a guess.
      if (!file?.buffer?.length) {
        throw badRequest(
          'That file is empty, so there is nothing to read. Pick a PDF that has content in it.',
          {
            code: 'EMPTY_FILE',
          },
        );
      }
      // Reading the conversation doubles as the ownership check (404 for foreign ids).
      await chatClient.getMessages(userId, conversationId, { limit: 1 });

      const existing = await documents.list({ userId, conversationId });
      if (existing.length >= limits.maxDocuments) {
        throw new AppError(
          409,
          `A conversation can hold up to ${limits.maxDocuments} PDFs. Remove one first.`,
          {
            code: 'TOO_MANY_DOCUMENTS',
          },
        );
      }

      const { pages, totalPages } = await extractPdfPages(file.buffer, {
        maxPages: limits.maxPages,
      });
      const chunks = await chunkPages(pages);
      return documents.ingest({
        userId,
        conversationId,
        filename: file.originalname,
        size: file.size,
        totalPages,
        chunks,
        pdfBuffer: file.buffer,
      });
    },

    list: ({ userId, conversationId }) => (store ? store.list({ userId, conversationId }) : []),
    count: ({ userId, conversationId }) => (store ? store.count({ userId, conversationId }) : 0),
    getPdf: ({ userId, documentId }) => requireStore().getPdf({ userId, documentId }),
    search: (params) => requireStore().search(params),
    remove: ({ userId, documentId }) => requireStore().removeDocument({ userId, documentId }),
    removeConversation: ({ userId, conversationId }) =>
      requireStore().removeConversation({ userId, conversationId }),
    store: () => requireStore(),
  };
};
