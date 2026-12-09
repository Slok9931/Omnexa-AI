import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { conversationToMarkdown, exportFileName } from '../utils/exportMarkdown.js';

const silent = { error() {}, warn() {}, info() {} };
const hex = (n) => n.toString(16).padStart(24, '0');

/** Minimal in-memory stand-ins for the two Mongoose models. */
const createFakeModels = () => {
  let seq = 0;
  const conversations = [];
  const messages = [];
  const matches = (doc, filter) =>
    Object.entries(filter).every(([k, v]) => String(doc[k]) === String(v));
  const chain = (rows) => {
    let result = rows;
    const api = {
      sort: () => {
        result = [...result].sort((a, b) => b.createdAt - a.createdAt);
        return api;
      },
      limit: (n) => {
        result = result.slice(0, n);
        return api;
      },
      select: () => api,
      lean: async () => result,
      then: (resolve) => resolve(result),
    };
    return api;
  };
  const Conversation = {
    create: async (doc) => {
      const row = { _id: hex(++seq), title: 'New Conversation', pinned: false, ...doc };
      conversations.push(row);
      return row;
    },
    findOne: async (filter) => conversations.find((c) => matches(c, filter)) ?? null,
    find: (filter) => chain(conversations.filter((c) => matches(c, filter))),
    findOneAndUpdate: async (filter, updates) => {
      const row = conversations.find((c) => matches(c, filter));
      return row ? Object.assign(row, updates) : null;
    },
    updateOne: async () => ({}),
    deleteOne: async (filter) => {
      const i = conversations.findIndex((c) => matches(c, filter));
      if (i >= 0) conversations.splice(i, 1);
    },
  };
  const Message = {
    create: async (doc) => {
      const row = { _id: hex(++seq), createdAt: seq, ...doc };
      messages.push(row);
      return row;
    },
    find: (filter) => chain(messages.filter((m) => matches(m, filter))),
    distinct: async () => [],
    deleteMany: async (filter) => {
      for (let i = messages.length - 1; i >= 0; i -= 1)
        if (matches(messages[i], filter)) messages.splice(i, 1);
    },
    deleteOne: async (filter) => {
      const i = messages.findIndex((m) => matches(m, filter));
      if (i >= 0) messages.splice(i, 1);
      return { deletedCount: i >= 0 ? 1 : 0 };
    },
    findOneAndUpdate: async (filter, updates) => {
      const row = messages.find((m) => matches(m, filter));
      return row ? Object.assign(row, updates) : null;
    },
  };
  return { Conversation, Message, conversations, messages };
};

let models;
let app;
const as = (userId) => (req) => req.set('x-user-id', userId);

beforeEach(() => {
  models = createFakeModels();
  app = createApp({ config: { NODE_ENV: 'test' }, logger: silent, models });
});

const createConversation = async (user) =>
  (await as(user)(request(app).get('/create-conversation'))).body;

test('requests without a user id are rejected', async () => {
  assert.equal((await request(app).get('/get-conversations')).status, 401);
});

test('users only see their own conversations', async () => {
  await createConversation('alice');
  await createConversation('bob');
  const res = await as('alice')(request(app).get('/get-conversations'));
  assert.equal(res.body.length, 1);
  assert.equal(res.body[0].userId, 'alice');
});

test("another user's conversation behaves as if it does not exist (IDOR regression)", async () => {
  const conversation = await createConversation('alice');
  const id = conversation._id;
  await as('alice')(
    request(app)
      .post('/save-message')
      .send({ conversationId: id, role: 'user', content: 'secret' }),
  );

  const attempts = [
    request(app).post('/get-messages').send({ conversationId: id }),
    request(app)
      .post('/save-message')
      .send({ conversationId: id, role: 'user', content: 'injected' }),
    request(app).post('/update-conversation').send({ id, title: 'hacked' }),
    request(app).post('/delete-conversation').send({ id }),
    request(app)
      .post('/delete-message')
      .send({ conversationId: id, messageId: hex(1) }),
    request(app)
      .post('/message-feedback')
      .send({ conversationId: id, messageId: hex(1), feedback: 'up' }),
    request(app).get('/export-conversation').query({ id }),
  ];
  for (const attempt of attempts) {
    assert.equal((await as('mallory')(attempt)).status, 404);
  }
  assert.equal(models.messages.length, 1, 'nothing was written or deleted');
  assert.equal(models.conversations[0].title, 'New Conversation');
});

test('malformed ids and bodies are rejected before touching the database', async () => {
  const bad = await as('alice')(
    request(app).post('/get-messages').send({ conversationId: 'not-an-id' }),
  );
  assert.equal(bad.status, 400);
  const empty = await as('alice')(
    request(app)
      .post('/update-conversation')
      .send({ id: hex(1) }),
  );
  assert.equal(empty.status, 400);
  const role = await as('alice')(
    request(app)
      .post('/save-message')
      .send({ conversationId: hex(1), role: 'system', content: 'x' }),
  );
  assert.equal(role.status, 400);
});

test('messages are returned oldest-first and honour the limit', async () => {
  const { _id } = await createConversation('alice');
  for (const content of ['one', 'two', 'three']) {
    await as('alice')(
      request(app).post('/save-message').send({ conversationId: _id, role: 'user', content }),
    );
  }
  const all = await as('alice')(request(app).post('/get-messages').send({ conversationId: _id }));
  assert.deepEqual(
    all.body.map((m) => m.content),
    ['one', 'two', 'three'],
  );
  const last2 = await as('alice')(
    request(app).post('/get-messages').send({ conversationId: _id, limit: 2 }),
  );
  assert.deepEqual(
    last2.body.map((m) => m.content),
    ['two', 'three'],
  );
});

test('rename, pin, feedback and delete work for the owner', async () => {
  const { _id } = await createConversation('alice');
  const renamed = await as('alice')(
    request(app).post('/update-conversation').send({ id: _id, title: '  My chat ' }),
  );
  assert.equal(renamed.body.title, 'My chat');
  const pinned = await as('alice')(
    request(app).post('/update-conversation').send({ id: _id, pinned: true }),
  );
  assert.equal(pinned.body.pinned, true);

  const saved = await as('alice')(
    request(app)
      .post('/save-message')
      .send({ conversationId: _id, role: 'assistant', content: 'hi' }),
  );
  const fb = await as('alice')(
    request(app)
      .post('/message-feedback')
      .send({ conversationId: _id, messageId: saved.body._id, feedback: 'down' }),
  );
  assert.equal(fb.body.feedback, 'down');
  const cleared = await as('alice')(
    request(app)
      .post('/message-feedback')
      .send({ conversationId: _id, messageId: saved.body._id, feedback: null }),
  );
  assert.equal(cleared.body.feedback, null);

  const del = await as('alice')(request(app).post('/delete-conversation').send({ id: _id }));
  assert.equal(del.body.deleted, true);
  assert.equal(models.messages.length, 0, 'messages are deleted with the conversation');
  assert.equal(models.conversations.length, 0);
});

test('export returns a Markdown attachment', async () => {
  const { _id } = await createConversation('alice');
  await as('alice')(
    request(app).post('/update-conversation').send({ id: _id, title: 'Trip plan!' }),
  );
  await as('alice')(
    request(app)
      .post('/save-message')
      .send({ conversationId: _id, role: 'user', content: 'Plan Rome' }),
  );
  const res = await as('alice')(request(app).get('/export-conversation').query({ id: _id }));
  assert.match(res.headers['content-type'], /text\/markdown/);
  assert.match(res.headers['content-disposition'], /trip-plan\.md/);
  assert.match(res.text, /# Trip plan!/);
  assert.match(res.text, /## You\n\nPlan Rome/);
});

test('conversationToMarkdown renders sources, files and attachments', () => {
  const md = conversationToMarkdown({ title: 'T' }, [
    { role: 'user', content: 'Q', attachments: [{ name: 'a.csv' }] },
    {
      role: 'assistant',
      content: 'A [1]',
      sources: [{ title: 'Doc', url: 'https://x.dev' }],
      artifacts: [{ title: 'Report', url: 'https://x.dev/r.pdf', format: 'pdf' }],
    },
  ]);
  assert.match(md, /Attached file: `a\.csv`/);
  assert.match(md, /1\. \[Doc\]\(https:\/\/x\.dev\)/);
  assert.match(md, /\[Report\]\(https:\/\/x\.dev\/r\.pdf\)/);
  assert.equal(exportFileName('!!!'), 'conversation.md');
});

test('PDF-style sources (page, no url) are accepted; web sources still need a valid url', async () => {
  const { _id } = await createConversation('alice');
  const save = (sources) =>
    as('alice')(
      request(app)
        .post('/save-message')
        .send({ conversationId: _id, role: 'assistant', content: 'a', sources }),
    );
  const pdf = await save([
    { title: 'report.pdf · p. 2', snippet: 'text', page: 2, documentId: 'doc-1' },
  ]);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.body.sources[0].page, 2);
  assert.equal((await save([{ title: 'x', url: 'not a url' }])).status, 400);
  assert.equal((await save([{ title: 'x', page: 0 }])).status, 400);
});

test('conversation deletion notifies the cleanup hook with the owner, and survives hook failures', async () => {
  const calls = [];
  const withHook = (hook) =>
    createApp({
      config: { NODE_ENV: 'test' },
      logger: silent,
      models,
      onConversationDeleted: hook,
    });

  const hooked = withHook(async (args) => calls.push(args));
  const { _id } = (await as('alice')(request(hooked).get('/create-conversation'))).body;
  const res = await as('alice')(request(hooked).post('/delete-conversation').send({ id: _id }));
  assert.equal(res.status, 200);
  assert.deepEqual(calls, [{ userId: 'alice', conversationId: _id }]);

  const failing = withHook(async () => {
    throw new Error('agent is down');
  });
  const second = (await as('alice')(request(failing).get('/create-conversation'))).body;
  const ok = await as('alice')(
    request(failing).post('/delete-conversation').send({ id: second._id }),
  );
  assert.equal(ok.status, 200, 'a failed cleanup never fails the delete');

  const other = (await as('alice')(request(hooked).get('/create-conversation'))).body;
  await as('mallory')(request(hooked).post('/delete-conversation').send({ id: other._id }));
  assert.equal(calls.length, 1, 'no cleanup is triggered for a delete that was refused');
});

test('the cleanup hook calls the agent service as the user, with the internal key', async () => {
  const { createConversationDeletedHook } = await import('../agentNotifier.js');
  const seen = [];
  const hook = createConversationDeletedHook({
    agentUrl: 'http://agent:8003',
    internalKey: 'k'.repeat(20),
    http: { delete: async (url, options) => seen.push({ url, ...options }) },
  });
  await hook({ userId: 'alice', conversationId: 'c1' });
  assert.equal(seen[0].url, 'http://agent:8003/documents');
  assert.deepEqual(seen[0].params, { conversationId: 'c1' });
  assert.equal(seen[0].headers['x-user-id'], 'alice');
  assert.equal(seen[0].headers['x-internal-key'], 'k'.repeat(20));
  assert.equal(
    createConversationDeletedHook({ agentUrl: undefined }),
    undefined,
    'disabled without an agent url',
  );
});
