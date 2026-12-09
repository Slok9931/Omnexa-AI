import test from 'node:test';
import assert from 'node:assert/strict';

const chunk = (text, page, chunkIndex) => ({ pageContent: text, metadata: { page, chunkIndex } });
const sampleChunks = [
  chunk('Revenue grew twenty four percent in the third quarter thanks to subscriptions', 1, 0),
  chunk('We will hire twelve engineers for the platform team and open a Lisbon office', 2, 1),
  chunk('Currency exposure and a delayed supplier contract could reduce margins', 3, 2),
];

const ingestSample = (store, overrides = {}) =>
  store.ingest({
    userId: 'alice',
    conversationId: 'c1',
    filename: 'report.pdf',
    size: 1234,
    totalPages: 3,
    chunks: sampleChunks,
    ...overrides,
  });

/**
 * Behaviour every document store must have. Runs against the in-memory fake
 * (always) and against a real Qdrant (when QDRANT_URL is set), so the fake
 * cannot drift from the real thing.
 *
 * @param {string} label
 * @param {() => Promise<object>} makeStore  returns a fresh, empty store
 */
export const runStoreContract = (label, makeStore, { skip = false } = {}) => {
  test(`${label}: an empty store has no documents`, { skip }, async () => {
    const store = await makeStore();
    assert.deepEqual(await store.list({ userId: 'u', conversationId: 'c' }), []);
    assert.equal(await store.count({ userId: 'u', conversationId: 'c' }), 0);
    assert.deepEqual(
      await store.search({ userId: 'u', conversationId: 'c', query: 'anything' }),
      [],
    );
    await store.removeConversation({ userId: 'u', conversationId: 'c' }); // must not throw
  });

  test(`${label}: ingest, list, count and similarity search`, { skip }, async () => {
    const store = await makeStore();
    const doc = await ingestSample(store);
    assert.equal(doc.chunks, 3);

    assert.equal(await store.count({ userId: 'alice', conversationId: 'c1' }), 3);
    const listed = await store.list({ userId: 'alice', conversationId: 'c1' });
    assert.deepEqual(
      listed.map(({ id, filename, pages, chunks }) => ({ id, filename, pages, chunks })),
      [{ id: doc.id, filename: 'report.pdf', pages: 3, chunks: 3 }],
    );

    const hits = await store.search({
      userId: 'alice',
      conversationId: 'c1',
      query: 'how many engineers will be hired',
      k: 2,
    });
    assert.equal(hits.length, 2);
    assert.equal(hits[0].page, 2, 'the hiring chunk ranks first');
    assert.equal(hits[0].filename, 'report.pdf');
    assert.ok(hits[0].score > hits[1].score);
  });

  test(`${label}: users and conversations are isolated from each other`, { skip }, async () => {
    const store = await makeStore();
    await ingestSample(store);
    await ingestSample(store, {
      userId: 'bob',
      conversationId: 'c9',
      filename: 'bob-secret.pdf',
      totalPages: 1,
      chunks: [chunk('bobs private salary negotiation notes about engineers', 1, 0)],
    });

    const asAlice = await store.search({
      userId: 'alice',
      conversationId: 'c1',
      query: 'salary negotiation notes',
      k: 10,
    });
    assert.ok(
      asAlice.every((hit) => hit.filename === 'report.pdf'),
      "alice never sees bob's chunks",
    );
    assert.deepEqual(
      await store.search({
        userId: 'alice',
        conversationId: 'c9',
        query: 'salary negotiation',
        k: 10,
      }),
      [],
    );
    assert.deepEqual(await store.list({ userId: 'alice', conversationId: 'c9' }), []);
    assert.equal(
      await store.count({ userId: 'bob', conversationId: 'c1' }),
      0,
      'same conversation id under another user is empty',
    );
  });

  test(`${label}: chunks are fetched by index in reading order`, { skip }, async () => {
    const store = await makeStore();
    const doc = await ingestSample(store);
    const picked = await store.chunks({
      userId: 'alice',
      conversationId: 'c1',
      documentId: doc.id,
      indices: [2, 0],
    });
    assert.deepEqual(
      picked.map((c) => c.chunkIndex),
      [0, 2],
    );
    assert.match(picked[0].text, /Revenue grew/);
    assert.deepEqual(
      await store.chunks({ userId: 'bob', conversationId: 'c1', documentId: doc.id, indices: [0] }),
      [],
    );
  });

  test(`${label}: delete removes only what it should`, { skip }, async () => {
    const store = await makeStore();
    const doc = await ingestSample(store);
    await ingestSample(store, {
      userId: 'bob',
      conversationId: 'c9',
      chunks: [chunk('bobs notes about taxes and budgets', 1, 0)],
      totalPages: 1,
    });

    await store.removeDocument({ userId: 'bob', documentId: doc.id });
    assert.equal(
      await store.count({ userId: 'alice', conversationId: 'c1' }),
      3,
      "bob cannot delete alice's document",
    );

    await store.removeDocument({ userId: 'alice', documentId: doc.id });
    assert.equal(await store.count({ userId: 'alice', conversationId: 'c1' }), 0);
    assert.equal(
      await store.count({ userId: 'bob', conversationId: 'c9' }),
      1,
      "bob's data is untouched",
    );

    await store.removeConversation({ userId: 'bob', conversationId: 'c9' });
    assert.equal(await store.count({ userId: 'bob', conversationId: 'c9' }), 0);
  });
};
