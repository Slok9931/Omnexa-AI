import { randomUUID } from 'node:crypto';
const VECTOR_FIELD = 'embedding';
const VECTOR_INDEX = 'omnexa_documents_vector';
const MAX_CANDIDATES = 10_000;

const toChunk = (document) => ({
  text: document.text,
  page: document.page,
  chunkIndex: document.chunkIndex,
  documentId: document.documentId,
  filename: document.filename,
});

/**
 * Per-user, per-conversation PDF chunks in MongoDB Atlas Vector Search.
 * Ownership fields are stored at the document root for mandatory pre-filters.
 */
export const createDocumentStore = ({
  embeddings,
  collection,
  fileCollection,
  vectorIndex = VECTOR_INDEX,
}) => {
  return {
    /** @returns the stored document's summary */
    async ingest({ userId, conversationId, filename, size, totalPages, chunks, pdfBuffer }) {
      const documentId = randomUUID();
      const uploadedAt = new Date().toISOString();
      const vectors = await embeddings.embedDocuments(chunks.map(({ pageContent }) => pageContent));
      if (vectors.length !== chunks.length)
        throw new Error('Embedding count does not match PDF chunks');

      const documents = chunks.map(({ pageContent, metadata }, index) => ({
        text: pageContent,
        embedding: vectors[index],
        page: metadata.page,
        chunkIndex: metadata.chunkIndex,
        userId,
        conversationId,
        documentId,
        filename,
        size,
        totalPages,
        chunkCount: chunks.length,
        uploadedAt,
      }));

      try {
        await collection.insertMany(documents);
        if (fileCollection && pdfBuffer) {
          await fileCollection.insertOne({
            userId,
            conversationId,
            documentId,
            filename,
            contentType: 'application/pdf',
            data: pdfBuffer,
            uploadedAt,
          });
        }
      } catch (error) {
        await collection.deleteMany({ userId, documentId }).catch(() => {});
        await fileCollection?.deleteMany({ userId, documentId }).catch(() => {});
        throw error;
      }
      return {
        id: documentId,
        filename,
        pages: totalPages,
        chunks: chunks.length,
        size,
        uploadedAt,
      };
    },

    async list({ userId, conversationId }) {
      const documents = await collection
        .find(
          { userId, conversationId, chunkIndex: 0 },
          {
            projection: {
              _id: 0,
              documentId: 1,
              filename: 1,
              totalPages: 1,
              chunkCount: 1,
              size: 1,
              uploadedAt: 1,
            },
          },
        )
        .sort({ uploadedAt: 1 })
        .toArray();
      return documents.map((document) => ({
        id: document.documentId,
        filename: document.filename,
        pages: document.totalPages,
        chunks: document.chunkCount,
        size: document.size,
        uploadedAt: document.uploadedAt,
      }));
    },

    count: ({ userId, conversationId }) => collection.countDocuments({ userId, conversationId }),

    async getPdf({ userId, documentId }) {
      if (!fileCollection) return null;
      const file = await fileCollection.findOne(
        { userId, documentId },
        { projection: { _id: 0, filename: 1, contentType: 1, data: 1 } },
      );
      return file;
    },

    /** Similarity search, always restricted to this user's conversation. */
    async search({ userId, conversationId, query, k = 6 }) {
      if (k <= 0) return [];
      const limit = Math.min(k, MAX_CANDIDATES);
      const queryVector = await embeddings.embedQuery(query);
      return collection
        .aggregate([
          {
            $vectorSearch: {
              index: vectorIndex,
              path: VECTOR_FIELD,
              queryVector,
              filter: { userId, conversationId },
              numCandidates: Math.min(MAX_CANDIDATES, limit * 20),
              limit,
            },
          },
          {
            $project: {
              _id: 0,
              text: 1,
              page: 1,
              chunkIndex: 1,
              documentId: 1,
              filename: 1,
              score: { $meta: 'vectorSearchScore' },
            },
          },
        ])
        .toArray();
    },

    /** Specific chunks of one document by index, in reading order. */
    async chunks({ userId, conversationId, documentId, indices }) {
      const documents = await collection
        .find(
          { userId, conversationId, documentId, chunkIndex: { $in: indices } },
          { projection: { _id: 0, text: 1, page: 1, chunkIndex: 1, documentId: 1, filename: 1 } },
        )
        .sort({ chunkIndex: 1 })
        .toArray();
      return documents.map(toChunk);
    },

    async removeDocument({ userId, documentId }) {
      await Promise.all([
        collection.deleteMany({ userId, documentId }),
        fileCollection?.deleteMany({ userId, documentId }),
      ]);
    },
    async removeConversation({ userId, conversationId }) {
      await Promise.all([
        collection.deleteMany({ userId, conversationId }),
        fileCollection?.deleteMany({ userId, conversationId }),
      ]);
    },
  };
};
