import { randomUUID } from 'node:crypto';
import { QdrantClient } from '@qdrant/js-client-rest';
import { QdrantVectorStore } from '@langchain/qdrant';

const INDEXED_FIELDS = ['userId', 'conversationId', 'documentId'];
const SCROLL_PAGE = 256;

/** Qdrant filter: every condition must match. Keys live under `metadata.` in LangChain payloads. */
const mustMatch = (conditions) => ({
  must: Object.entries(conditions).map(([key, value]) => ({
    key: `metadata.${key}`,
    match: Array.isArray(value) ? { any: value } : { value },
  })),
});

const isNotFound = (error) => error?.status === 404;

const toChunk = ({ payload }) => ({
  text: payload.content,
  page: payload.metadata.page,
  chunkIndex: payload.metadata.chunkIndex,
  documentId: payload.metadata.documentId,
  filename: payload.metadata.filename,
});

/**
 * Per-user, per-conversation PDF chunk storage on top of Qdrant.
 *
 * All users share one collection; isolation comes from a mandatory
 * `userId` (+ `conversationId`) filter on every read and delete. Payload
 * indexes on those fields keep the filters fast.
 *
 * Each document has exactly one chunk with `chunkIndex = 0`, which carries the
 * document-level metadata, so listing documents is a cheap lookup rather than
 * a scan of every vector.
 */
export const createDocumentStore = ({
  embeddings,
  url,
  apiKey,
  collection,
  client = new QdrantClient({ url, apiKey }),
}) => {
  const vectors = new QdrantVectorStore(embeddings, { client, collectionName: collection });
  let ready;

  /** Creates the collection (sized by a real embedding) and its payload indexes once. */
  const ensureReady = () => {
    ready ??= (async () => {
      await vectors.ensureCollection();
      for (const field of INDEXED_FIELDS) {
        await client.createPayloadIndex(collection, {
          field_name: `metadata.${field}`,
          field_schema: 'keyword',
          wait: true,
        });
      }
    })().catch((error) => {
      ready = undefined; // do not cache a failure
      throw error;
    });
    return ready;
  };

  /** Reads against a collection that does not exist yet behave as "no documents". */
  const orEmpty = async (operation, empty) => {
    try {
      return await operation();
    } catch (error) {
      if (isNotFound(error)) return empty;
      throw error;
    }
  };

  const scrollAll = async (filter) => {
    const points = [];
    let offset;
    do {
      const page = await client.scroll(collection, {
        filter,
        limit: SCROLL_PAGE,
        offset,
        with_payload: true,
        with_vector: false,
      });
      points.push(...page.points);
      offset = page.next_page_offset ?? undefined;
    } while (offset !== undefined);
    return points;
  };

  const remove = async (conditions) => {
    await orEmpty(
      () => client.delete(collection, { wait: true, filter: mustMatch(conditions) }),
      undefined,
    );
  };

  return {
    /** @returns the stored document's summary */
    async ingest({ userId, conversationId, filename, size, totalPages, chunks }) {
      await ensureReady();
      const documentId = randomUUID();
      const uploadedAt = new Date().toISOString();

      const documents = chunks.map(({ pageContent, metadata }) => ({
        pageContent,
        metadata: {
          ...metadata,
          userId,
          conversationId,
          documentId,
          filename,
          size,
          totalPages,
          chunkCount: chunks.length,
          uploadedAt,
        },
      }));

      try {
        await vectors.addDocuments(documents);
      } catch (error) {
        await remove({ userId, documentId }).catch(() => {}); // never leave a half-indexed document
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
      const points = await orEmpty(
        () => scrollAll(mustMatch({ userId, conversationId, chunkIndex: 0 })),
        [],
      );
      return points
        .map(({ payload: { metadata } }) => ({
          id: metadata.documentId,
          filename: metadata.filename,
          pages: metadata.totalPages,
          chunks: metadata.chunkCount,
          size: metadata.size,
          uploadedAt: metadata.uploadedAt,
        }))
        .sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt));
    },

    async count({ userId, conversationId }) {
      const { count } = await orEmpty(
        () =>
          client.count(collection, { filter: mustMatch({ userId, conversationId }), exact: true }),
        { count: 0 },
      );
      return count;
    },

    /** Similarity search, always restricted to this user's conversation. */
    async search({ userId, conversationId, query, k = 6 }) {
      const results = await orEmpty(
        () => vectors.similaritySearchWithScore(query, k, mustMatch({ userId, conversationId })),
        [],
      );
      return results.map(([doc, score]) => ({
        text: doc.pageContent,
        page: doc.metadata.page,
        chunkIndex: doc.metadata.chunkIndex,
        documentId: doc.metadata.documentId,
        filename: doc.metadata.filename,
        score,
      }));
    },

    /** Specific chunks of one document by index, in reading order. */
    async chunks({ userId, conversationId, documentId, indices }) {
      const points = await orEmpty(
        () => scrollAll(mustMatch({ userId, conversationId, documentId, chunkIndex: indices })),
        [],
      );
      return points.map(toChunk).sort((a, b) => a.chunkIndex - b.chunkIndex);
    },

    removeDocument: ({ userId, documentId }) => remove({ userId, documentId }),
    removeConversation: ({ userId, conversationId }) => remove({ userId, conversationId }),
  };
};
