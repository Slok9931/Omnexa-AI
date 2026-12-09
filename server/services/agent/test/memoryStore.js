import { randomUUID } from 'node:crypto';
import { fakeEmbeddings } from './fakeEmbeddings.js';

const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);

/**
 * In-memory stand-in for the Qdrant document store with identical semantics
 * (per-user filters, one summary per document, reading-order chunk fetches).
 * Kept honest by running the same contract tests against both implementations.
 */
export const createMemoryStore = () => {
  let points = [];
  const owned = (p, userId, conversationId) =>
    p.userId === userId && (conversationId === undefined || p.conversationId === conversationId);
  const spy = { searches: [] };

  const store = {
    spy,
    async ingest({ userId, conversationId, filename, size, totalPages, chunks }) {
      const documentId = randomUUID();
      const uploadedAt = new Date().toISOString();
      const vectors = await fakeEmbeddings.embedDocuments(chunks.map((c) => c.pageContent));
      chunks.forEach((chunk, i) =>
        points.push({
          userId,
          conversationId,
          documentId,
          filename,
          size,
          totalPages,
          uploadedAt,
          chunkCount: chunks.length,
          text: chunk.pageContent,
          page: chunk.metadata.page,
          chunkIndex: chunk.metadata.chunkIndex,
          vector: vectors[i],
        }),
      );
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
      return points
        .filter((p) => owned(p, userId, conversationId) && p.chunkIndex === 0)
        .map((p) => ({
          id: p.documentId,
          filename: p.filename,
          pages: p.totalPages,
          chunks: p.chunkCount,
          size: p.size,
          uploadedAt: p.uploadedAt,
        }))
        .sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt));
    },
    async count({ userId, conversationId }) {
      return points.filter((p) => owned(p, userId, conversationId)).length;
    },
    async search({ userId, conversationId, query, k = 6 }) {
      spy.searches.push(query);
      const q = await fakeEmbeddings.embedQuery(query);
      return points
        .filter((p) => owned(p, userId, conversationId))
        .map((p) => ({
          text: p.text,
          page: p.page,
          chunkIndex: p.chunkIndex,
          documentId: p.documentId,
          filename: p.filename,
          score: dot(q, p.vector),
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, k);
    },
    async chunks({ userId, conversationId, documentId, indices }) {
      return points
        .filter(
          (p) =>
            owned(p, userId, conversationId) &&
            p.documentId === documentId &&
            indices.includes(p.chunkIndex),
        )
        .map((p) => ({
          text: p.text,
          page: p.page,
          chunkIndex: p.chunkIndex,
          documentId: p.documentId,
          filename: p.filename,
        }))
        .sort((a, b) => a.chunkIndex - b.chunkIndex);
    },
    async removeDocument({ userId, documentId }) {
      points = points.filter((p) => !(p.userId === userId && p.documentId === documentId));
    },
    async removeConversation({ userId, conversationId }) {
      points = points.filter((p) => !(p.userId === userId && p.conversationId === conversationId));
    },
  };
  return store;
};
