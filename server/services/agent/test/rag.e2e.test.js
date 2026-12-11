import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { graph } from '../graph/graph.js';
import { createTurnService } from '../services/turn.service.js';
import { createDocumentService } from '../services/document.service.js';
import { clearModelOverrides, overrideModel } from '../config/llmModels.js';
import { AppError } from '../../../shared/errors.js';
import { createMemoryStore } from './memoryStore.js';
import { makePdf } from './pdfFixtures.js';

const silent = { error() {}, warn() {}, info() {} };
const CONVO = 'a'.repeat(24);
const LIMITS = { maxMb: 1, maxPages: 50, maxDocuments: 2 };

/** Scripted model: `invoke` answers via `reply`, `stream` yields the given words. */
const createFakeModel = ({ reply = () => 'chat', words = ['ok'] } = {}) => {
  const calls = [];
  return {
    calls,
    invoke: async (input) => {
      calls.push(input);
      return { content: reply(String(typeof input === 'string' ? input : JSON.stringify(input))) };
    },
    stream: async function* (messages) {
      calls.push(messages);
      for (const word of words) yield { content: word };
    },
  };
};

const createFakeChatClient = ({ stored = [], owner = true } = {}) => {
  const saved = [];
  let seq = 100;
  return {
    saved,
    getMessages: async () => {
      if (!owner) throw new AppError(404, 'Conversation not found');
      return stored;
    },
    saveMessage: async (_user, message) => {
      const row = {
        _id: String(++seq).padStart(24, '0'),
        images: [],
        artifacts: [],
        sources: [],
        ...message,
      };
      saved.push(row);
      return row;
    },
    deleteMessage: async () => {},
    renameConversation: async () => {},
  };
};

const build = ({
  chatClient = createFakeChatClient(),
  store = createMemoryStore(),
  enabled = true,
} = {}) => {
  const documents = createDocumentService({
    store: enabled ? store : null,
    chatClient,
    limits: LIMITS,
  });
  const turns = createTurnService({
    graph,
    logger: silent,
    chatClient,
    authClient: { getPreferences: async () => ({}) },
    documents,
  });
  return {
    app: createApp({ config: { NODE_ENV: 'test' }, logger: silent, turns, documents }),
    store,
    chatClient,
  };
};

const as = (user, req) => req.set('x-user-id', user);
const upload = (
  app,
  user,
  buffer,
  { name = 'report.pdf', type = 'application/pdf', conversationId = CONVO } = {},
) =>
  as(user, request(app).post('/documents'))
    .field('conversationId', conversationId)
    .attach('file', buffer, { filename: name, contentType: type });

const parseSSE = (text) =>
  text
    .split('\n\n')
    .filter((f) => f.startsWith('event:'))
    .map((f) => ({
      event: /^event: (.+)$/m.exec(f)[1],
      data: JSON.parse(/^data: (.+)$/m.exec(f)[1]),
    }));

const stream = (app, user, body) =>
  as(user, request(app).post('/chat/stream'))
    .send({ conversationId: CONVO, ...body })
    .buffer(true)
    .parse((res, cb) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (data += c));
      res.on('end', () => cb(null, data));
    });

const REPORT_PAGES = [
  'Quarterly report. Revenue grew twenty four percent in the third quarter, driven by the new subscription tier.',
  'Hiring plan. We will hire twelve engineers in Q4 for the platform team. The Lisbon office opens in January.',
  'Risks. Currency exposure and a delayed supplier contract could reduce margins by three percent.',
];

beforeEach(() => clearModelOverrides());
after(() => clearModelOverrides());

test('upload parses, chunks and stores a PDF, then it can be listed and deleted', async () => {
  const { app, store } = build();
  const res = await upload(app, 'alice', await makePdf(REPORT_PAGES));
  assert.equal(res.status, 201);
  assert.equal(res.body.document.filename, 'report.pdf');
  assert.equal(res.body.document.pages, 3);
  assert.ok(res.body.document.chunks >= 3);
  assert.equal(
    await store.count({ userId: 'alice', conversationId: CONVO }),
    res.body.document.chunks,
  );

  const listed = await as('alice', request(app).get('/documents')).query({ conversationId: CONVO });
  assert.equal(listed.body.enabled, true);
  assert.equal(listed.body.documents.length, 1);
  assert.deepEqual(listed.body.limits, LIMITS);

  const del = await as('alice', request(app).delete(`/documents/${res.body.document.id}`));
  assert.equal(del.status, 200);
  assert.equal(await store.count({ userId: 'alice', conversationId: CONVO }), 0);
});

test('uploads are validated: type, bytes, size, count, text layer', async () => {
  const { app } = build();
  const noFile = await as('alice', request(app).post('/documents')).field('conversationId', CONVO);
  assert.equal(noFile.body.code, 'FILE_REQUIRED');

  // The bytes, not the browser's reported size, decide whether a file is empty.
  const empty = await upload(app, 'alice', Buffer.alloc(0), { name: 'empty.pdf' });
  assert.equal(empty.status, 400);
  assert.equal(empty.body.code, 'EMPTY_FILE');
  assert.match(empty.body.message, /empty/);

  const fakePdf = await upload(
    app,
    'alice',
    Buffer.from('MZ not a pdf but named like one, long enough'),
    { name: 'evil.pdf' },
  );
  assert.equal(fakePdf.status, 400);
  assert.equal(fakePdf.body.code, 'INVALID_PDF');

  const tooBig = await upload(
    app,
    'alice',
    Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(1.2 * 1024 * 1024)]),
  );
  assert.equal(tooBig.status, 413);

  const scanned = await upload(app, 'alice', await makePdf(['', '']));
  assert.equal(scanned.status, 422);
  assert.equal(scanned.body.code, 'PDF_NO_TEXT');

  const badId = await upload(app, 'alice', await makePdf(REPORT_PAGES), { conversationId: 'nope' });
  assert.equal(badId.status, 400);

  const pdf = await makePdf(REPORT_PAGES);
  assert.equal((await upload(app, 'alice', pdf)).status, 201);
  assert.equal((await upload(app, 'alice', pdf, { name: 'second.pdf' })).status, 201);
  const third = await upload(app, 'alice', pdf, { name: 'third.pdf' });
  assert.equal(third.status, 409);
  assert.equal(third.body.code, 'TOO_MANY_DOCUMENTS');
});

test('a conversation the user does not own cannot receive uploads', async () => {
  const { app, store } = build({ chatClient: createFakeChatClient({ owner: false }) });
  const res = await upload(app, 'mallory', await makePdf(REPORT_PAGES));
  assert.equal(res.status, 404);
  assert.equal(
    await store.count({ userId: 'mallory', conversationId: CONVO }),
    0,
    'nothing was indexed',
  );
});

test("users cannot delete or list each other's documents", async () => {
  const { app } = build();
  const { body } = await upload(app, 'alice', await makePdf(REPORT_PAGES));
  await as('mallory', request(app).delete(`/documents/${body.document.id}`));
  assert.equal(
    (await as('alice', request(app).get('/documents')).query({ conversationId: CONVO })).body
      .documents.length,
    1,
  );
  assert.equal(
    (await as('mallory', request(app).get('/documents')).query({ conversationId: CONVO })).body
      .documents.length,
    0,
  );
});

test('conversation cascade removes its documents', async () => {
  const { app, store } = build();
  await upload(app, 'alice', await makePdf(REPORT_PAGES));
  const res = await as('alice', request(app).delete('/documents')).query({ conversationId: CONVO });
  assert.equal(res.status, 200);
  assert.equal(await store.count({ userId: 'alice', conversationId: CONVO }), 0);
});

test('when RAG is not configured the feature reports disabled and uploads answer 503', async () => {
  const { app } = build({ enabled: false });
  const listed = await as('alice', request(app).get('/documents')).query({ conversationId: CONVO });
  assert.deepEqual([listed.status, listed.body.enabled, listed.body.documents], [200, false, []]);
  const res = await upload(app, 'alice', await makePdf(REPORT_PAGES));
  assert.equal(res.status, 503);
  assert.equal(res.body.code, 'RAG_NOT_CONFIGURED');
});

test('the rag agent answers from retrieved excerpts and cites pages', async () => {
  const model = createFakeModel({ words: ['Twelve engineers [1].'] });
  overrideModel('*', model);
  const { app, chatClient } = build({
    chatClient: createFakeChatClient({ stored: [{ _id: '1', role: 'user', content: 'x' }] }),
  });
  await upload(app, 'alice', await makePdf(REPORT_PAGES));

  const events = parseSSE(
    (await stream(app, 'alice', { prompt: 'How many engineers will be hired?', agent: 'rag' }))
      .body,
  );
  assert.deepEqual(events.map((e) => e.event).slice(0, 3), ['meta', 'status', 'sources']);
  assert.equal(events[0].data.agent, 'rag');

  const sources = events.find((e) => e.event === 'sources').data.sources;
  assert.ok(
    sources.some((s) => s.page === 2 && /report\.pdf · p\. 2/.test(s.title)),
    'the hiring page is cited',
  );
  assert.ok(
    sources.every((s) => s.url === undefined),
    'PDF sources have no link',
  );

  const system = model.calls.find(Array.isArray)[0].content;
  assert.match(system, /twelve engineers/);
  assert.match(system, /\[\d\] report\.pdf, page \d/);
  assert.match(system, /Answer ONLY from the excerpts/);
  assert.match(system, /couldn't find this information in the uploaded PDF/);

  const reply = chatClient.saved.find((m) => m.role === 'assistant');
  assert.equal(reply.agent, 'rag');
  assert.ok(reply.sources.length > 0);
});

test('an unrelated question is still handed to the model with the strict not-found rule', async () => {
  const model = createFakeModel({
    words: ["I couldn't find this information in the uploaded PDF."],
  });
  overrideModel('*', model);
  const { app } = build({
    chatClient: createFakeChatClient({ stored: [{ _id: '1', role: 'user', content: 'x' }] }),
  });
  await upload(app, 'alice', await makePdf(REPORT_PAGES));
  const events = parseSSE(
    (await stream(app, 'alice', { prompt: 'What is the capital of Peru?', agent: 'rag' })).body,
  );
  const text = events
    .filter((e) => e.event === 'token')
    .map((e) => e.data.text)
    .join('');
  assert.match(text, /couldn't find this information/);
});

test('follow-up questions are rewritten into a standalone search query', async () => {
  const model = createFakeModel({
    reply: () => 'when does the Lisbon office open',
    words: ['January [1].'],
  });
  overrideModel('*', model);
  const stored = [
    { _id: '1', role: 'user', content: 'Tell me about the Lisbon office' },
    { _id: '2', role: 'assistant', content: 'It is part of the hiring plan.' },
  ];
  const { app, store } = build({ chatClient: createFakeChatClient({ stored }) });
  await upload(app, 'alice', await makePdf(REPORT_PAGES));
  await stream(app, 'alice', { prompt: 'and when does it open?', agent: 'rag' });
  assert.equal(
    store.spy.searches.at(-1),
    'when does the Lisbon office open',
    'the rewritten query was searched, not "and when does it open?"',
  );
});

test('a summary request samples the whole document', async () => {
  const model = createFakeModel({ words: ['Summary.'] });
  overrideModel('*', model);
  const { app, store } = build({
    chatClient: createFakeChatClient({ stored: [{ _id: '1', role: 'user', content: 'x' }] }),
  });
  await upload(app, 'alice', await makePdf(REPORT_PAGES));
  const searchesBefore = store.spy.searches.length;
  await stream(app, 'alice', { prompt: 'Summarize this PDF', agent: 'rag' });
  assert.equal(
    store.spy.searches.length,
    searchesBefore,
    'no similarity search for a broad question',
  );
  const system = model.calls.find(Array.isArray)[0].content;
  for (const phrase of ['Revenue grew', 'Lisbon office', 'Currency exposure'])
    assert.match(system, new RegExp(phrase));
});

test('asking the rag agent with no PDF gives a helpful answer without calling the model', async () => {
  const model = createFakeModel();
  overrideModel('*', model);
  const { app } = build({
    chatClient: createFakeChatClient({ stored: [{ _id: '1', role: 'user', content: 'x' }] }),
  });
  const events = parseSSE(
    (await stream(app, 'alice', { prompt: 'what does the PDF say?', agent: 'rag' })).body,
  );
  assert.match(
    events.find((e) => e.event === 'done').data.message.content,
    /no PDF in this conversation/i,
  );
  assert.equal(model.calls.filter(Array.isArray).length, 0, 'no model call was made');
});

test('auto routing: picks rag only when a PDF exists, and ignores it otherwise', async () => {
  const model = createFakeModel({ reply: () => 'rag', words: ['ok'] });
  overrideModel('*', model);
  const stored = [{ _id: '1', role: 'user', content: 'x' }];

  const without = build({ chatClient: createFakeChatClient({ stored }) });
  const noDocs = parseSSE(
    (await stream(without.app, 'alice', { prompt: 'what do the numbers say', agent: 'auto' })).body,
  );
  assert.equal(
    noDocs[0].data.agent,
    'chat',
    'the router said rag but there is no PDF, so it falls back to chat',
  );

  const withDocs = build({ chatClient: createFakeChatClient({ stored }) });
  await upload(withDocs.app, 'alice', await makePdf(REPORT_PAGES));
  const routerPrompts = [];
  overrideModel('*', {
    ...model,
    invoke: async (input) => {
      routerPrompts.push(String(input));
      return { content: 'rag' };
    },
  });
  const events = parseSSE(
    (await stream(withDocs.app, 'alice', { prompt: 'what do the numbers say', agent: 'auto' }))
      .body,
  );
  assert.equal(events[0].data.agent, 'rag');
  assert.match(routerPrompts[0], /rag: The user uploaded PDF/, 'the router is told a PDF exists');
});

test('PDFs from another conversation or user are never used as context', async () => {
  const model = createFakeModel({ words: ['ok'] });
  overrideModel('*', model);
  const { app } = build({
    chatClient: createFakeChatClient({ stored: [{ _id: '1', role: 'user', content: 'x' }] }),
  });
  await upload(app, 'alice', await makePdf(REPORT_PAGES));
  const events = parseSSE(
    (await stream(app, 'bob', { prompt: 'How many engineers?', agent: 'rag' })).body,
  );
  assert.match(
    events.find((e) => e.event === 'done').data.message.content,
    /no PDF in this conversation/i,
  );
});
