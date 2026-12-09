import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evenlySpacedIndices,
  groupExcerpts,
  isBroadQuestion,
  retrieveExcerpts,
} from '../rag/retrieval.js';
import { createMemoryStore } from './memoryStore.js';

test('isBroadQuestion catches whole-document requests only', () => {
  for (const q of [
    'Summarize this PDF',
    'give me an overview',
    'What is this document about?',
    'key takeaways please',
    'what are the main points',
    'tl;dr',
  ]) {
    assert.equal(isBroadQuestion(q), true, q);
  }
  for (const q of [
    'How many engineers will be hired?',
    'What was Q3 revenue growth?',
    'who is the CFO',
  ]) {
    assert.equal(isBroadQuestion(q), false, q);
  }
});

test('evenlySpacedIndices spreads picks across the whole document', () => {
  assert.deepEqual(evenlySpacedIndices(100, 5), [0, 25, 50, 74, 99]);
  assert.deepEqual(evenlySpacedIndices(3, 12), [0, 1, 2], 'a short document is included whole');
  assert.deepEqual(evenlySpacedIndices(10, 1), [0]);
  assert.deepEqual(evenlySpacedIndices(0, 5), []);
  const picks = evenlySpacedIndices(500, 12);
  assert.equal(picks[0], 0);
  assert.equal(picks.at(-1), 499);
  assert.equal(new Set(picks).size, picks.length);
});

test('groupExcerpts numbers one excerpt per page and merges chunks of the same page', () => {
  const groups = groupExcerpts([
    { documentId: 'd', filename: 'a.pdf', page: 2, text: 'first' },
    { documentId: 'd', filename: 'a.pdf', page: 2, text: 'second' },
    { documentId: 'd', filename: 'a.pdf', page: 5, text: 'third' },
    { documentId: 'e', filename: 'b.pdf', page: 2, text: 'other doc same page number' },
  ]);
  assert.deepEqual(
    groups.map((g) => [g.n, g.filename, g.page]),
    [
      [1, 'a.pdf', 2],
      [2, 'a.pdf', 5],
      [3, 'b.pdf', 2],
    ],
  );
  assert.match(groups[0].text, /first[\s\S]*second/);
});

const seed = async () => {
  const store = createMemoryStore();
  const chunks = Array.from({ length: 30 }, (_, i) => ({
    pageContent:
      i === 17
        ? 'The Lisbon office opens in January with twelve engineers'
        : `Filler paragraph number ${i} about assorted operations`,
    metadata: { page: Math.floor(i / 3) + 1, chunkIndex: i },
  }));
  await store.ingest({
    userId: 'u',
    conversationId: 'c',
    filename: 'plan.pdf',
    size: 1,
    totalPages: 10,
    chunks,
  });
  return store;
};

test('a specific question retrieves the most similar chunks, in reading order', async () => {
  const store = await seed();
  const excerpts = await retrieveExcerpts({
    store,
    userId: 'u',
    conversationId: 'c',
    query: 'when does the Lisbon office open',
    question: 'when does the Lisbon office open',
  });
  assert.ok(excerpts.length <= 6);
  assert.ok(excerpts.some((e) => /Lisbon office opens/.test(e.text)));
  assert.deepEqual(
    excerpts.map((e) => e.page),
    [...excerpts.map((e) => e.page)].sort((a, b) => a - b),
  );
});

test('a broad question samples the whole document instead of searching', async () => {
  const store = await seed();
  const before = store.spy.searches.length;
  const excerpts = await retrieveExcerpts({
    store,
    userId: 'u',
    conversationId: 'c',
    query: 'summarize this pdf',
    question: 'Summarize this PDF',
  });
  assert.equal(store.spy.searches.length, before, 'no similarity search was needed');
  const pages = excerpts.map((e) => e.page);
  assert.equal(pages[0], 1, 'starts at the beginning');
  assert.equal(pages.at(-1), 10, 'reaches the end');
});

test('no documents means no excerpts', async () => {
  assert.deepEqual(
    await retrieveExcerpts({
      store: createMemoryStore(),
      userId: 'u',
      conversationId: 'c',
      query: 'x',
      question: 'summarize',
    }),
    [],
  );
});
