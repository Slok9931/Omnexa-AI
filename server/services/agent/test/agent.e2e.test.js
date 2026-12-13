import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import request from 'supertest';
import { createApp } from '../app.js';
import { graph } from '../graph/graph.js';
import { createTurnService } from '../services/turn.service.js';
import { clearModelOverrides, overrideModel } from '../config/llmModels.js';
import { setSearchTool } from '../config/tavily.js';
import { AppError } from '../../../shared/errors.js';

const silent = { error() {}, warn() {}, info() {} };
const CONVO = 'a'.repeat(24);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Scripted model: `invoke` answers via `reply(text)`, `stream` yields words. */
const createFakeModel = ({
  reply = () => 'chat',
  words = ['Hello', ' ', 'world'],
  delay = 0,
  fail = false,
} = {}) => {
  const calls = [];
  return {
    calls,
    invoke: async (input) => {
      calls.push(input);
      return { content: reply(typeof input === 'string' ? input : JSON.stringify(input)) };
    },
    stream: async function* (messages, { signal } = {}) {
      calls.push(messages);
      if (fail) throw new Error('provider exploded');
      for (const word of words) {
        if (signal?.aborted) return;
        if (delay) await sleep(delay);
        yield { content: word };
      }
    },
  };
};

/** In-memory chat + auth clients. */
const createFakeClients = ({ stored = [], owner = true, instructions = '' } = {}) => {
  const saved = [];
  const deleted = [];
  const renamed = [];
  let seq = 100;
  return {
    saved,
    deleted,
    renamed,
    chatClient: {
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
      deleteMessage: async (_user, _conv, id) => deleted.push(id),
      renameConversation: async (_user, _id, title) => renamed.push(title),
    },
    authClient: { getPreferences: async () => ({ customInstructions: instructions }) },
  };
};

const build = (clients) => {
  const turns = createTurnService({ graph, logger: silent, ...clients });
  return createApp({ config: { NODE_ENV: 'test' }, logger: silent, turns });
};

const parseSSE = (text) =>
  text
    .split('\n\n')
    .filter((frame) => frame.startsWith('event:'))
    .map((frame) => {
      const [, event] = /^event: (.+)$/m.exec(frame);
      const [, data] = /^data: (.+)$/m.exec(frame);
      return { event, data: JSON.parse(data) };
    });

const stream = (app, body) =>
  request(app)
    .post('/chat/stream')
    .set('x-user-id', 'u1')
    .send({ conversationId: CONVO, ...body })
    .buffer(true)
    .parse((res, cb) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => cb(null, data));
    });

beforeEach(() => {
  clearModelOverrides();
  setSearchTool(null);
});
after(() => {
  clearModelOverrides();
  setSearchTool(null);
});

test('streams meta, tokens, done and a generated title for a first message', async () => {
  const model = createFakeModel({ reply: () => 'Greeting', words: ['Hel', 'lo ', 'there'] });
  overrideModel('*', model);
  const clients = createFakeClients();
  const res = await stream(build(clients), { prompt: 'hi', agent: 'chat' });

  assert.match(res.headers['content-type'], /text\/event-stream/);
  const events = parseSSE(res.body);
  const names = events.map((e) => e.event);
  const titles = events.filter((e) => e.event === 'title');

  // The title is generated alongside the answer, so it is published the moment
  // it exists instead of being held back until the answer finishes.
  assert.equal(titles.length, 1, 'a first message gets exactly one title');
  assert.equal(titles[0].data.title, 'Greeting');
  assert.ok(
    names.indexOf('title') < names.indexOf('done'),
    'the title arrives before done, not after the answer finishes',
  );
  // The title is additive: it does not disturb the order of the answer events.
  assert.deepEqual(
    events.filter((e) => e.event !== 'title').map((e) => e.event),
    ['meta', 'token', 'token', 'token', 'done'],
  );
  assert.equal(events.find((e) => e.event === 'meta').data.agent, 'chat');
  assert.equal(
    events
      .filter((e) => e.event === 'token')
      .map((e) => e.data.text)
      .join(''),
    'Hello there',
  );
  assert.equal(events.find((e) => e.event === 'done').data.message.content, 'Hello there');

  assert.deepEqual(
    clients.saved.map((m) => [m.role, m.content]),
    [
      ['user', 'hi'],
      ['assistant', 'Hello there'],
    ],
  );
  assert.deepEqual(clients.renamed, ['Greeting']);
});

test('system prompt carries custom instructions, and history excludes the current prompt once', async () => {
  const model = createFakeModel();
  overrideModel('*', model);
  const stored = [
    { _id: '1', role: 'user', content: 'earlier question' },
    { _id: '2', role: 'assistant', content: 'earlier answer' },
  ];
  await stream(build(createFakeClients({ stored, instructions: 'Always answer in French' })), {
    prompt: 'now',
    agent: 'chat',
  });

  const messages = model.calls.find(Array.isArray);
  const texts = messages.map((m) => m.content);
  assert.match(texts[0], /Always answer in French/);
  assert.deepEqual(
    texts.slice(1),
    ['earlier question', 'earlier answer', 'now'],
    'prompt appears exactly once (duplicate-prompt regression)',
  );
});

test('auto routing: rules decide obvious requests, invalid LLM output falls back to chat', async () => {
  overrideModel('*', createFakeModel({ reply: () => 'I would say: banana', words: ['ok'] }));
  const diagram = parseSSE(
    (
      await stream(
        build(createFakeClients({ stored: [{ _id: '1', role: 'user', content: 'x' }] })),
        { prompt: 'sequence diagram of OAuth login', agent: 'auto' },
      )
    ).body,
  );
  assert.equal(diagram[0].data.agent, 'diagram');

  const fallback = parseSSE(
    (
      await stream(
        build(createFakeClients({ stored: [{ _id: '1', role: 'user', content: 'x' }] })),
        { prompt: 'tell me a story', agent: 'auto' },
      )
    ).body,
  );
  assert.equal(fallback[0].data.agent, 'chat');
});

test('search agent emits sources, then chat answers from them', async () => {
  setSearchTool({
    invoke: async () => ({
      results: [{ title: 'Doc A', url: 'https://a.dev', content: 'Alpha facts' }],
      images: ['https://img.dev/1.png'],
    }),
  });
  const model = createFakeModel({ words: ['Alpha [1]'] });
  overrideModel('*', model);
  const clients = createFakeClients({ stored: [{ _id: '1', role: 'user', content: 'x' }] });
  const events = parseSSE(
    (await stream(build(clients), { prompt: 'latest on alpha', agent: 'search' })).body,
  );

  assert.deepEqual(events.map((e) => e.event).slice(0, 4), ['meta', 'status', 'sources', 'token']);
  assert.equal(events[2].data.sources[0].url, 'https://a.dev');
  const system = model.calls.find(Array.isArray)[0].content;
  assert.match(system, /\[1\] Doc A/);
  assert.match(system, /Alpha facts/);

  const reply = clients.saved.find((m) => m.role === 'assistant');
  assert.equal(reply.sources[0].title, 'Doc A');
  assert.deepEqual(reply.images, ['https://img.dev/1.png']);
});

test('regenerate deletes the old reply and answers the last user message without re-saving it', async () => {
  overrideModel('*', createFakeModel({ words: ['Fresh'] }));
  const stored = [
    { _id: 'u0', role: 'user', content: 'first' },
    { _id: 'a0', role: 'assistant', content: 'first answer' },
    { _id: 'u1', role: 'user', content: 'second' },
    { _id: 'a1', role: 'assistant', content: 'old second answer' },
  ];
  const clients = createFakeClients({ stored });
  const events = parseSSE((await stream(build(clients), { regenerate: true, agent: 'chat' })).body);

  assert.deepEqual(clients.deleted, ['a1']);
  assert.deepEqual(
    clients.saved.map((m) => [m.role, m.content]),
    [['assistant', 'Fresh']],
  );
  assert.equal(events.find((e) => e.event === 'done').data.message.content, 'Fresh');
  assert.equal(
    events.some((e) => e.event === 'title'),
    false,
  );
});

test('attachments reach the model but the stored user message keeps the typed prompt', async () => {
  const model = createFakeModel();
  overrideModel('*', model);
  const clients = createFakeClients({ stored: [{ _id: '1', role: 'user', content: 'x' }] });
  await stream(build(clients), {
    prompt: 'summarise',
    agent: 'chat',
    attachments: [{ name: 'notes.txt', content: 'SECRET-NOTES' }],
  });

  const human = model.calls.find(Array.isArray).at(-1).content;
  assert.match(human, /summarise/);
  assert.match(human, /File: notes\.txt/);
  assert.match(human, /SECRET-NOTES/);
  const userMessage = clients.saved.find((m) => m.role === 'user');
  assert.equal(userMessage.content, 'summarise');
  assert.deepEqual(userMessage.attachments, [
    { name: 'notes.txt', size: 12, content: 'SECRET-NOTES' },
  ]);
});

test('a conversation the user does not own fails with a JSON 404 before any stream starts', async () => {
  overrideModel('*', createFakeModel());
  const res = await request(build(createFakeClients({ owner: false })))
    .post('/chat/stream')
    .set('x-user-id', 'mallory')
    .send({ conversationId: CONVO, prompt: 'hi' });
  assert.equal(res.status, 404);
  assert.match(res.headers['content-type'], /json/);
});

test('request validation', async () => {
  const app = build(createFakeClients());
  const post = (body) => request(app).post('/chat/stream').set('x-user-id', 'u1').send(body);
  assert.equal((await post({ conversationId: CONVO })).status, 400);
  assert.equal((await post({ conversationId: 'bad', prompt: 'x' })).status, 400);
  assert.equal((await post({ conversationId: CONVO, prompt: 'x', agent: 'root' })).status, 400);
  assert.equal(
    (
      await post({
        conversationId: CONVO,
        prompt: 'x',
        attachments: Array(6).fill({ name: 'a', content: 'b' }),
      })
    ).status,
    400,
  );
  assert.equal(
    (await request(app).post('/chat/stream').send({ conversationId: CONVO, prompt: 'x' })).status,
    401,
  );
});

test('model failures surface as a clean SSE error event', async () => {
  overrideModel('*', createFakeModel({ fail: true }));
  const clients = createFakeClients({ stored: [{ _id: '1', role: 'user', content: 'x' }] });
  const events = parseSSE((await stream(build(clients), { prompt: 'hi', agent: 'chat' })).body);
  const error = events.find((e) => e.event === 'error');
  assert.ok(error);
  assert.equal(
    error.data.message,
    "Sorry, I couldn't finish that request. Please try again, or tell me a little more about what you need.",
    'the user gets a plain sentence; provider details are not leaked',
  );
  assert.equal(clients.saved.filter((m) => m.role === 'assistant').length, 0);
});

test('a first-turn error still generates and emits the conversation title', async () => {
  overrideModel('*', createFakeModel({ reply: () => 'Greeting', fail: true }));
  const clients = createFakeClients();
  const events = parseSSE((await stream(build(clients), { prompt: 'hi', agent: 'chat' })).body);

  const titleIndex = events.findIndex((e) => e.event === 'title');
  const errorIndex = events.findIndex((e) => e.event === 'error');
  assert.ok(errorIndex > -1, 'the turn still fails');
  assert.ok(titleIndex > -1, 'a failed first turn still gets its title');
  assert.ok(
    titleIndex < errorIndex,
    'the title is published as soon as it is generated, before the error closes the turn',
  );
  assert.equal(events[titleIndex].data.title, 'Greeting');
  assert.deepEqual(clients.renamed, ['Greeting']);
});

test('JSON endpoint keeps the original response contract', async () => {
  overrideModel('*', createFakeModel({ words: ['Plain answer'] }));
  const clients = createFakeClients({ stored: [{ _id: '1', role: 'user', content: 'x' }] });
  const res = await request(build(clients))
    .post('/chat')
    .set('x-user-id', 'u1')
    .send({ conversationId: CONVO, prompt: 'hi', agent: 'chat' });
  assert.equal(res.status, 200);
  assert.equal(res.body.answer, 'Plain answer');
  assert.deepEqual(res.body.images, []);
  assert.deepEqual(res.body.artifacts, []);
});

test('client disconnect aborts generation and keeps the partial answer', async () => {
  overrideModel(
    '*',
    createFakeModel({ words: ['one ', 'two ', 'three ', 'four ', 'five ', 'six '], delay: 60 }),
  );
  const clients = createFakeClients({ stored: [{ _id: '1', role: 'user', content: 'x' }] });
  const server = http.createServer(build(clients));
  await new Promise((resolve) => server.listen(0, resolve));
  try {
    const controller = new AbortController();
    const res = await fetch(`http://127.0.0.1:${server.address().port}/chat/stream`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-user-id': 'u1' },
      body: JSON.stringify({ conversationId: CONVO, prompt: 'count', agent: 'chat' }),
      signal: controller.signal,
    });
    const reader = res.body.getReader();
    let seen = '';
    while (!/token/.test(seen)) seen += new TextDecoder().decode((await reader.read()).value);
    controller.abort();
    await sleep(500);

    const reply = clients.saved.find((m) => m.role === 'assistant');
    assert.ok(reply, 'partial answer was saved');
    assert.ok(
      reply.content.length > 0 && reply.content !== 'one two three four five six ',
      `got "${reply.content}"`,
    );
  } finally {
    server.closeAllConnections?.();
    server.close();
  }
});
