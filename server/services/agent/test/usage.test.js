import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { AIMessage } from '@langchain/core/messages';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { FakeListChatModel } from '@langchain/core/utils/testing';
import { Annotation, StateGraph } from '@langchain/langgraph';
import { createApp } from '../app.js';
import { graph } from '../graph/graph.js';
import { createTurnService } from '../services/turn.service.js';
import { clearModelOverrides, overrideModel } from '../config/llmModels.js';
import { createCollector, createUsageStore, runWithUsage, usageCallback } from '../utils/usage.js';
import { withSearchCache } from '../config/tavily.js';
import { CONVO, createFakeChatClient, createFakeModel, silent } from './helpers.js';

/** A chat model that reports provider token usage, like Groq does. */
class MeteredFakeModel extends BaseChatModel {
  constructor({ input, output, ...fields }) {
    super(fields);
    this.counts = { input, output };
  }

  _llmType() {
    return 'metered-fake';
  }

  async _generate() {
    const message = new AIMessage({
      content: 'ok',
      usage_metadata: {
        input_tokens: this.counts.input,
        output_tokens: this.counts.output,
        total_tokens: this.counts.input + this.counts.output,
      },
    });
    return { generations: [{ text: 'ok', message }] };
  }
}

/** The slice of ioredis the usage store uses, kept in memory. */
const createFakeRedis = () => {
  const hashes = new Map();
  return {
    hashes,
    hincrby: async (key, field, by) => {
      const hash = hashes.get(key) ?? {};
      hash[field] = String((Number(hash[field]) || 0) + by);
      hashes.set(key, hash);
    },
    hgetall: async (key) => hashes.get(key) ?? {},
    expire: async () => 1,
  };
};

const DAY = new Date('2026-12-12T10:00:00Z');

describe('token metering', () => {
  it('counts the tokens the provider reports', async () => {
    const model = new MeteredFakeModel({ input: 12, output: 5, callbacks: [usageCallback] });
    const collector = createCollector();
    await runWithUsage(collector, () => model.invoke('hi'));
    assert.deepEqual(
      { input: collector.input, output: collector.output, estimated: collector.estimated },
      { input: 12, output: 5, estimated: 0 },
    );
  });

  it('estimates from text length when the provider reports nothing', async () => {
    const model = new FakeListChatModel({
      responses: ['x'.repeat(40)],
      callbacks: [usageCallback],
    });
    const collector = createCollector();
    await runWithUsage(collector, () => model.invoke('y'.repeat(400)));
    assert.equal(collector.estimated, 1);
    assert.ok(collector.input >= 100, `input estimate was ${collector.input}`);
    assert.equal(collector.output, 10);
  });

  it('still counts a call made inside a LangGraph node', async () => {
    const model = new MeteredFakeModel({ input: 7, output: 3, callbacks: [usageCallback] });
    const State = Annotation.Root({ out: Annotation() });
    const app = new StateGraph(State)
      .addNode('talk', async () => ({ out: (await model.invoke('hello')).content }))
      .addEdge('__start__', 'talk')
      .addEdge('talk', '__end__')
      .compile();
    const collector = createCollector();
    await runWithUsage(collector, () => app.invoke({}));
    assert.equal(collector.input + collector.output, 10);
  });

  it('ignores model calls made outside a turn', async () => {
    const model = new FakeListChatModel({ responses: ['hi'], callbacks: [usageCallback] });
    await assert.doesNotReject(model.invoke('hello'));
  });
});

describe('usage store', () => {
  it('adds up a day and reports the summary', async () => {
    const store = createUsageStore({ redis: createFakeRedis(), dailyBudget: 1000, now: () => DAY });
    await store.record('u1', { agent: 'chat', input: 100, output: 50, turn: true });
    await store.record('u1', { agent: 'search', input: 200, output: 100, turn: true });
    await store.record('u2', { agent: 'chat', input: 999, output: 1, turn: true });

    const summary = await store.summary('u1', 30);
    assert.equal(summary.budget, 1000);
    assert.deepEqual(summary.today, { tokens: 450, input: 300, output: 150, turns: 2 });
    assert.equal(summary.days.length, 30);
    assert.equal(summary.days.at(-1).date, '2026-12-12');
    assert.deepEqual(
      summary.byAgent.map(({ agent, tokens }) => [agent, tokens]),
      [
        ['search', 300],
        ['chat', 150],
      ],
    );
  });

  it('flags the allowance as spent once the budget is reached', async () => {
    const store = createUsageStore({ redis: createFakeRedis(), dailyBudget: 100, now: () => DAY });
    assert.equal((await store.check('u1')).limited, false);
    await store.record('u1', { agent: 'chat', input: 60, output: 40, turn: true });
    const state = await store.check('u1');
    assert.equal(state.limited, true);
    assert.equal(state.resetsAt, '2026-12-13T00:00:00.000Z');
  });

  it('has no limit when the budget is 0, and fails open when Redis is down', async () => {
    const free = createUsageStore({ redis: createFakeRedis(), dailyBudget: 0, now: () => DAY });
    await free.record('u1', { agent: 'chat', input: 5_000_000, output: 0 });
    assert.equal((await free.check('u1')).limited, false);

    const broken = {
      hincrby: async () => {
        throw new Error('down');
      },
      hgetall: async () => {
        throw new Error('down');
      },
      expire: async () => {},
    };
    const store = createUsageStore({
      redis: broken,
      dailyBudget: 10,
      now: () => DAY,
      logger: silent,
    });
    assert.equal((await store.check('u1')).limited, false);
    await assert.doesNotReject(store.record('u1', { agent: 'chat', input: 1, output: 1 }));
    assert.equal((await store.summary('u1')).today.tokens, 0);
  });
});

describe('cost controls through the agent service', () => {
  let redis;
  let store;
  let chatClient;
  let app;

  beforeEach(() => {
    redis = createFakeRedis();
    store = createUsageStore({ redis, dailyBudget: 100, now: () => new Date() });
    chatClient = createFakeChatClient();
    const turns = createTurnService({
      graph,
      logger: silent,
      chatClient,
      authClient: { getPreferences: async () => ({}) },
      usage: store,
    });
    app = createApp({ config: { NODE_ENV: 'test' }, logger: silent, turns, usage: store });
    overrideModel('*', createFakeModel({ reply: () => 'chat', words: ['hello'] }));
  });
  afterEach(() => clearModelOverrides());

  const ask = () =>
    request(app)
      .post('/chat')
      .set('x-user-id', 'u1')
      .send({ conversationId: CONVO, prompt: 'hi', agent: 'chat' });

  it('refuses a new message once the daily allowance is used, and saves nothing', async () => {
    await store.record('u1', { agent: 'chat', input: 80, output: 30, turn: true });
    const before = chatClient.saved.length;
    const res = await ask();
    assert.equal(res.status, 429);
    assert.equal(res.body.code, 'DAILY_BUDGET_REACHED');
    assert.match(res.body.message, /allowance/i);
    assert.equal(chatClient.saved.length, before);
  });

  it('counts a finished turn and serves it from /usage', async () => {
    const res = await ask();
    assert.equal(res.status, 200);
    const usage = await request(app).get('/usage').set('x-user-id', 'u1');
    assert.equal(usage.status, 200);
    assert.equal(usage.body.today.turns, 1);
    assert.equal(usage.body.budget, 100);
    assert.equal(usage.body.byAgent[0].agent, 'chat');
  });

  it("does not show one user another user's usage", async () => {
    await ask();
    const other = await request(app).get('/usage').set('x-user-id', 'u2');
    assert.equal(other.body.today.turns, 0);
  });
});

describe('web search cache', () => {
  const memoryCache = () => {
    const map = new Map();
    return { get: async (k) => map.get(k) ?? null, set: async (k, v) => void map.set(k, v) };
  };

  it('answers a repeated query from the cache, ignoring case and spacing', async () => {
    let calls = 0;
    const tool = {
      invoke: async () => ({ results: [{ url: 'https://example.com', n: ++calls }] }),
    };
    const cached = withSearchCache('general', tool, memoryCache());
    const first = await cached.invoke({ query: 'Latest  Node version' });
    const second = await cached.invoke({ query: 'latest node version' });
    assert.equal(calls, 1);
    assert.deepEqual(second, first);
  });

  it('does not remember empty or failed searches', async () => {
    let calls = 0;
    const tool = { invoke: async () => (++calls, { results: [] }) };
    const cached = withSearchCache('general', tool, memoryCache());
    await cached.invoke({ query: 'nothing' });
    await cached.invoke({ query: 'nothing' });
    assert.equal(calls, 2);
  });

  it('keeps different kinds of search apart', async () => {
    const cache = memoryCache();
    let calls = 0;
    const tool = { invoke: async () => ({ results: [{ n: ++calls }] }) };
    await withSearchCache('general', tool, cache).invoke({ query: 'same' });
    await withSearchCache('recent', tool, cache).invoke({ query: 'same' });
    assert.equal(calls, 2);
  });
});
