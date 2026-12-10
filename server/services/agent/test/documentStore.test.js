import { createDocumentStore } from '../rag/documentStore.js';
import { fakeEmbeddings } from './fakeEmbeddings.js';
import { createMemoryStore } from './memoryStore.js';
import { runStoreContract } from './storeContract.js';

const dot = (left, right) => left.reduce((sum, value, index) => sum + value * right[index], 0);

const matches = (document, filter) =>
  Object.entries(filter).every(([key, value]) => {
    if (value && typeof value === 'object' && '$in' in value)
      return value.$in.includes(document[key]);
    return document[key] === value;
  });

const createMongoCollection = () => {
  const documents = [];
  return {
    async insertMany(records) {
      documents.push(...records);
    },
    find(filter, { projection } = {}) {
      let found = documents.filter((document) => matches(document, filter));
      const cursor = {
        sort(fields) {
          const [[field, direction]] = Object.entries(fields);
          found = found.sort((left, right) => direction * (left[field] > right[field] ? 1 : -1));
          return cursor;
        },
        async toArray() {
          return found.map((document) =>
            projection
              ? Object.fromEntries(
                  Object.keys(projection)
                    .filter((key) => projection[key])
                    .map((key) => [key, document[key]]),
                )
              : { ...document },
          );
        },
      };
      return cursor;
    },
    async countDocuments(filter) {
      return documents.filter((document) => matches(document, filter)).length;
    },
    aggregate(pipeline) {
      const { filter, queryVector, limit } = pipeline[0].$vectorSearch;
      const projection = pipeline[1].$project;
      const found = documents
        .filter((document) => matches(document, filter))
        .map((document) => ({ document, score: dot(queryVector, document.embedding) }))
        .sort((left, right) => right.score - left.score)
        .slice(0, limit)
        .map(({ document, score }) =>
          Object.fromEntries(
            Object.entries(projection)
              .filter(([key, include]) => include === 1 && key !== '_id')
              .map(([key]) => [key, document[key]])
              .concat([['score', score]]),
          ),
        );
      return { toArray: async () => found };
    },
    async deleteMany(filter) {
      const remaining = documents.filter((document) => !matches(document, filter));
      const deletedCount = documents.length - remaining.length;
      documents.splice(0, documents.length, ...remaining);
      return { deletedCount };
    },
  };
};

runStoreContract('memory store', async () => createMemoryStore());

runStoreContract('MongoDB store adapter', async () =>
  createDocumentStore({ embeddings: fakeEmbeddings, collection: createMongoCollection() }),
);
