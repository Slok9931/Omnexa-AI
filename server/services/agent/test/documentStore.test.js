import { after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { QdrantClient } from '@qdrant/js-client-rest';
import { createDocumentStore } from '../rag/documentStore.js';
import { fakeEmbeddings } from './fakeEmbeddings.js';
import { createMemoryStore } from './memoryStore.js';
import { runStoreContract } from './storeContract.js';

// The same contract runs against the in-memory fake and, when available, a real Qdrant:
//   docker run -p 6333:6333 qdrant/qdrant   then   QDRANT_URL=http://localhost:6333 npm test
const QDRANT_URL = process.env.QDRANT_URL;
const client = QDRANT_URL ? new QdrantClient({ url: QDRANT_URL }) : null;
const created = [];

runStoreContract('memory store', async () => createMemoryStore());

runStoreContract(
  'qdrant store',
  async () => {
    const collection = `test_${randomUUID().slice(0, 8)}`;
    created.push(collection);
    return createDocumentStore({ embeddings: fakeEmbeddings, collection, client });
  },
  { skip: QDRANT_URL ? false : 'QDRANT_URL is not set' },
);

after(async () => {
  await Promise.all(created.map((name) => client.deleteCollection(name).catch(() => {})));
});
