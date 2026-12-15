import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { ChatOpenAI } from '@langchain/openai';
import { ChatAnthropic } from '@langchain/anthropic';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { ChatOpenRouter } from '@langchain/openrouter';
import { ChatGroq } from '@langchain/groq';
import { createApp } from '../app.js';
import { graph } from '../graph/graph.js';
import { createTurnService } from '../services/turn.service.js';
import {
  clearModelCache,
  clearModelOverrides,
  freeModelsBuilt,
  getModel,
  overrideModel,
  selectUserLlm,
  setUserModelFactory,
} from '../config/llmModels.js';
import { classifyProviderError } from '../utils/providerErrors.js';
import { setSearchTool } from '../config/tavily.js';
import { clearMemoryCache } from '../utils/memory.js';
import { AppError } from '../../../shared/errors.js';
import { AGENT_CHOICES } from '../../../shared/agents.js';
import { createFakeChatClient, createFakeModel, parseSSE, CONVO } from './helpers.js';

/**
 * Bring your own key. The rule under test: when a user picked a model for the
 * agent they are using (or for Auto), that ONE model serves every call of the
 * turn: router, research, summaries, the agents, the title. The free models
 * are never consulted, and one user's key never serves another user's turn.
 */

const SECRET = 'sk-ant-THIS-IS-A-SECRET-KEY-1234';
const ANTHROPIC = { provider: 'anthropic', model: 'claude-sonnet-5-5' };
const OPENAI = { provider: 'openai', model: 'gpt-4o' };

const FREE_ENV = ['GROQ_API_KEY', 'OPENROUTER_API_KEY'];
const savedEnv = {};

beforeEach(() => {
  // No free-model credentials at all: if a BYOK turn ever reaches a free model it throws.
  for (const name of FREE_ENV) {
    if (!(name in savedEnv)) savedEnv[name] = process.env[name];
    delete process.env[name];
  }
  clearModelOverrides();
  clearModelCache();
  clearMemoryCache();
  setUserModelFactory(null);
  setSearchTool(null);
});
after(() => {
  for (const name of FREE_ENV) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
  clearModelOverrides();
  clearModelCache();
  setUserModelFactory(null);
  setSearchTool(null);
});

const settings = (models, keys = { anthropic: SECRET, openai: 'sk-openai-123456789' }) => ({
  keys,
  models,
});

// ---------------------------------------------------------------------------
// selectUserLlm
// ---------------------------------------------------------------------------

test('an empty slot means the free models run', () => {
  assert.equal(selectUserLlm(settings({}), 'auto'), null);
  assert.equal(selectUserLlm(undefined, 'chat'), null);
  assert.equal(selectUserLlm({}, 'chat'), null);
});

test('the slot is the agent the user picked: another slot never applies', () => {
  const s = settings({ auto: ANTHROPIC });
  assert.equal(selectUserLlm(s, 'chat'), null, 'an Auto choice does not leak into Chat');
  assert.equal(selectUserLlm(s, 'coding'), null);
  assert.equal(selectUserLlm(s, 'auto').model, 'claude-sonnet-5-5');
});

test('every agent choice can have its own slot', () => {
  for (const slot of AGENT_CHOICES) {
    const llm = selectUserLlm(settings({ [slot]: OPENAI }), slot);
    assert.equal(llm.provider, 'openai', slot);
  }
});

test('the key travels with the choice but is invisible to logging, JSON and spreads', () => {
  const llm = selectUserLlm(settings({ auto: ANTHROPIC }), 'auto');
  assert.equal(llm.apiKey, SECRET, 'the model builder can read it');
  assert.ok(!JSON.stringify(llm).includes(SECRET));
  assert.ok(!JSON.stringify({ ...llm }).includes(SECRET));
  assert.ok(!Object.keys(llm).includes('apiKey'));
  assert.ok(!String(JSON.stringify({ configurable: { llm } })).includes(SECRET));
  assert.ok(Object.isFrozen(llm));
});

test('a chosen model whose provider key is missing is an error, never a silent free-model fallback', () => {
  const s = settings({ auto: ANTHROPIC }, { openai: 'sk-openai-123456789' });
  assert.throws(
    () => selectUserLlm(s, 'auto'),
    (error) =>
      error instanceof AppError &&
      error.status === 422 &&
      error.code === 'PROVIDER_KEY_MISSING' &&
      /Anthropic/.test(error.message),
  );
});

// ---------------------------------------------------------------------------
// getModel
// ---------------------------------------------------------------------------

const ROLES = [
  'chat',
  'pdf',
  'ppt',
  'diagram',
  'rag',
  'image',
  'coding',
  'router',
  'intent',
  'title',
];

const withUser = (choice, key = 'sk-test-1234567890') => ({
  configurable: {
    llm: selectUserLlm({ keys: { [choice.provider]: key }, models: { auto: choice } }, 'auto'),
  },
});

test('with a user model, every role resolves to that provider and model, and no free model is built', async () => {
  const cases = [
    [{ provider: 'openai', model: 'gpt-4o' }, ChatOpenAI],
    [{ provider: 'anthropic', model: 'claude-sonnet-5-5' }, ChatAnthropic],
    [{ provider: 'google', model: 'gemini-2.5-flash' }, ChatGoogleGenerativeAI],
    [{ provider: 'openrouter', model: 'deepseek/deepseek-chat' }, ChatOpenRouter],
  ];
  for (const [choice, Klass] of cases) {
    for (const role of ROLES) {
      const model = await getModel(role, withUser(choice));
      assert.ok(model instanceof Klass, `${choice.provider}/${role}`);
      assert.equal(model.model, choice.model, `${choice.provider}/${role}`);
    }
  }
  assert.deepEqual(freeModelsBuilt(), [], 'the free models were never consulted');
});

test('user models are built per call and never cached', async () => {
  const config = withUser(OPENAI);
  const a = await getModel('chat', config);
  const b = await getModel('chat', config);
  assert.notEqual(a, b);
  assert.deepEqual(freeModelsBuilt(), []);
});

test('helper roles run cold and short; answers keep the provider defaults', async () => {
  const router = await getModel('router', withUser(OPENAI));
  const chat = await getModel('chat', withUser(OPENAI));
  assert.equal(router.temperature, 0);
  assert.equal(chat.temperature, undefined);

  const claudeRouter = await getModel('router', withUser(ANTHROPIC));
  const claudeChat = await getModel('chat', withUser(ANTHROPIC));
  assert.equal(claudeRouter.temperature, 0);
  assert.ok(claudeRouter.maxTokens > 0 && claudeRouter.maxTokens < claudeChat.maxTokens);
  assert.ok(claudeChat.maxTokens >= 4096, 'Anthropic always gets an explicit output cap');
});

test('OpenAI reasoning models are not given a temperature they would reject', async () => {
  const model = await getModel('router', withUser({ provider: 'openai', model: 'gpt-5' }));
  assert.equal(model.temperature, undefined);
  const o = await getModel('router', withUser({ provider: 'openai', model: 'o3-mini' }));
  assert.equal(o.temperature, undefined);
});

test('without a user model the free models run exactly as before', async () => {
  process.env.GROQ_API_KEY = 'gsk-test';
  process.env.OPENROUTER_API_KEY = 'sk-or-test';
  assert.ok((await getModel('chat')) instanceof ChatGroq);
  assert.ok((await getModel('chat', { configurable: { llm: null } })) instanceof ChatGroq);
  assert.ok((await getModel('coding', {})) instanceof ChatOpenRouter);
  assert.deepEqual(freeModelsBuilt().sort(), ['coding', 'main']);
});

test('test overrides still win over everything', async () => {
  const fake = createFakeModel();
  overrideModel('*', fake);
  assert.equal(await getModel('chat', withUser(OPENAI)), fake);
});

test('an unknown provider cannot be used to reach an arbitrary endpoint', async () => {
  const llm = Object.freeze({ provider: 'evil', model: 'x' });
  await assert.rejects(
    () => getModel('chat', { configurable: { llm } }),
    (error) => error.code === 'PROVIDER_UNSUPPORTED',
  );
});

// ---------------------------------------------------------------------------
// Source guard: no call site may forget to pass the turn's config
// ---------------------------------------------------------------------------

test('every getModel() call in the agent service passes the turn config', () => {
  const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
  const offenders = [];
  let calls = 0;
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name === 'test') continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith('.js')) {
        const source = readFileSync(path, 'utf8');
        for (const match of source.matchAll(/getModel\(([^)]*)\)/g)) {
          calls += 1;
          if (!match[1].includes(',')) offenders.push(`${relative(root, path)}: ${match[0]}`);
        }
      }
    }
  };
  walk(root);
  assert.ok(calls >= 12, `expected to find the call sites (found ${calls})`);
  assert.deepEqual(
    offenders,
    [],
    'a getModel(role) without config would silently use a free model',
  );
});

// ---------------------------------------------------------------------------
// classifyProviderError
// ---------------------------------------------------------------------------

const err = (message, status) => Object.assign(new Error(message), status ? { status } : {});

test('a rejected key, empty account, rate limit and unknown model each get their own plain message', () => {
  const llm = { provider: 'anthropic', model: 'claude-x' };
  const code = (e) => classifyProviderError(e, llm)?.code;

  assert.equal(code(err('invalid x-api-key', 401)), 'PROVIDER_KEY_INVALID');
  assert.equal(code(err('Incorrect API key provided: sk-abc', 401)), 'PROVIDER_KEY_INVALID');
  assert.equal(
    code(err('[400 Bad Request] API key not valid. Please pass a valid API key.', 400)),
    'PROVIDER_KEY_INVALID',
  );
  assert.equal(code(err('forbidden', 403)), 'PROVIDER_KEY_INVALID');

  assert.equal(code(err('You exceeded your current quota', 429)), 'PROVIDER_BILLING');
  assert.equal(code(err('Your credit balance is too low', 400)), 'PROVIDER_BILLING');
  assert.equal(code(err('payment required', 402)), 'PROVIDER_BILLING');

  assert.equal(code(err('Rate limit reached', 429)), 'PROVIDER_RATE_LIMITED');
  assert.equal(code(err('too many requests')), 'PROVIDER_RATE_LIMITED');

  assert.equal(code(err('model: claude-x', 404)), 'PROVIDER_MODEL_NOT_FOUND');
  assert.equal(code(err('The model `gpt-9` does not exist')), 'PROVIDER_MODEL_NOT_FOUND');
});

test('a bad key is never a 401 (the web app would sign the user out), and the provider text is not echoed', () => {
  const llm = { provider: 'openai', model: 'gpt-4o' };
  const mapped = classifyProviderError(err(`Incorrect API key provided: ${SECRET}`, 401), llm);
  assert.equal(mapped.status, 422);
  assert.ok(!mapped.message.includes(SECRET));
  assert.ok(!mapped.message.includes('Incorrect API key'));
  assert.match(mapped.message, /OpenAI/);
  assert.match(mapped.message, /Settings/);
});

test('outages, our own errors and the free models are left to the generic handling', () => {
  const llm = { provider: 'openai', model: 'gpt-4o' };
  assert.equal(classifyProviderError(err('upstream exploded', 500), llm), null);
  assert.equal(classifyProviderError(err('bad gateway', 502), llm), null);
  assert.equal(classifyProviderError(err('something odd'), llm), null);
  assert.equal(classifyProviderError(new AppError(401, 'ours'), llm), null);
  assert.equal(
    classifyProviderError(err('invalid x-api-key', 401), null),
    null,
    'no user model, no mapping',
  );
});

// ---------------------------------------------------------------------------
// End to end: the real graph, a scripted provider
// ---------------------------------------------------------------------------

const silent = { error() {}, warn() {}, info() {} };

const buildApp = ({
  settingsFor,
  chatClient = createFakeChatClient({ stored: [] }),
  logger = silent,
}) => {
  const turns = createTurnService({
    graph,
    logger,
    chatClient,
    authClient: { getPreferences: async () => ({}), getLlmSettings: settingsFor },
  });
  return { app: createApp({ config: { NODE_ENV: 'test' }, logger, turns }), chatClient };
};

const streamTurn = (app, body, user = 'u1') =>
  request(app)
    .post('/chat/stream')
    .set('x-user-id', user)
    .send({ conversationId: CONVO, ...body })
    .buffer(true)
    .parse((res, cb) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => cb(null, data));
    });

/** A provider that answers like the planner/PDF/chat scripts the other e2e tests use. */
const scriptedModel = (extra = {}) =>
  createFakeModel({
    reply: (text) => {
      if (text.includes('You are the planner')) {
        return JSON.stringify({
          steps: [
            { agent: 'chat', task: 'say hello' },
            { agent: 'pdf', task: 'write a document about tea' },
          ],
        });
      }
      if (text.includes('You decide whether a web search')) return '{"search": false}';
      if (text.includes("Omnexa AI's PDF agent")) return 'I would rather not write that.';
      if (text.includes('Write a title')) return 'Tea time';
      return 'chat';
    },
    words: ['Hello', ' there'],
    ...extra,
  });

const recordingFactory = (model = scriptedModel()) => {
  const seen = [];
  setUserModelFactory((llm, role) => {
    seen.push({ provider: llm.provider, model: llm.model, apiKey: llm.apiKey, role });
    return model;
  });
  return seen;
};

test('Auto mode with the user own model: router, research, agents and title all use it, and nothing else', async () => {
  const seen = recordingFactory();
  const { app } = buildApp({ settingsFor: async () => settings({ auto: ANTHROPIC }) });

  const res = await streamTurn(app, {
    prompt: 'Say hello, then write a pdf about tea',
    agent: 'auto',
  });
  const events = parseSSE(res.body);

  assert.ok(
    events.some((e) => e.event === 'done'),
    'the turn completed',
  );
  const roles = new Set(seen.map((call) => call.role));
  for (const role of ['router', 'chat', 'pdf', 'title']) {
    assert.ok(roles.has(role), `the ${role} step ran on the user's model (saw: ${[...roles]})`);
  }
  assert.ok(seen.length >= 5);
  assert.ok(
    seen.every((call) => call.provider === 'anthropic' && call.model === 'claude-sonnet-5-5'),
    'every single call used the one chosen model',
  );
  assert.ok(seen.every((call) => call.apiKey === SECRET));
  assert.deepEqual(freeModelsBuilt(), [], 'no free model was touched');
});

test('picking one agent uses that agent slot for every call, whatever the other slots hold', async () => {
  const seen = recordingFactory(
    createFakeModel({
      reply: (text) =>
        text.includes('You are an intent classifier') ? 'CODE_EXPLANATION' : 'chat',
      words: ['Sure'],
    }),
  );
  const { app } = buildApp({
    settingsFor: async () => settings({ auto: OPENAI, coding: ANTHROPIC }),
  });

  const res = await streamTurn(app, { prompt: 'Explain this loop', agent: 'coding' });
  assert.ok(parseSSE(res.body).some((e) => e.event === 'done'));

  const roles = new Set(seen.map((call) => call.role));
  assert.ok(roles.has('intent') && roles.has('coding'));
  assert.ok(
    seen.every((call) => call.provider === 'anthropic'),
    'the Auto slot (OpenAI) is ignored when a specific agent is used',
  );
});

test('an agent without its own slot runs the free models, even if Auto has one', async () => {
  const free = createFakeModel({ words: ['free answer'] });
  overrideModel('*', free); // stands in for the free models
  const seen = recordingFactory();
  const { app } = buildApp({ settingsFor: async () => settings({ auto: ANTHROPIC }) });

  const res = await streamTurn(app, { prompt: 'hello', agent: 'chat' });
  assert.ok(parseSSE(res.body).some((e) => e.event === 'token'));
  assert.deepEqual(seen, [], 'the user model was not used');
  assert.ok(free.calls.length > 0);
});

test("two users at the same time never get each other's model", async () => {
  setUserModelFactory((llm) =>
    createFakeModel({
      reply: () => 'chat',
      words: [`answered-by-${llm.model}`],
    }),
  );
  const byUser = {
    alice: settings({ chat: { provider: 'anthropic', model: 'claude-alice' } }),
    bob: settings({ chat: { provider: 'openai', model: 'gpt-bob' } }),
  };
  const { app } = buildApp({ settingsFor: async (userId) => byUser[userId] });

  const [a, b] = await Promise.all([
    streamTurn(app, { prompt: 'hi', agent: 'chat' }, 'alice'),
    streamTurn(app, { prompt: 'hi', agent: 'chat' }, 'bob'),
  ]);
  const text = (res) =>
    parseSSE(res.body)
      .filter((e) => e.event === 'token')
      .map((e) => e.data.text)
      .join('');
  assert.equal(text(a), 'answered-by-claude-alice');
  assert.equal(text(b), 'answered-by-gpt-bob');
});

test('a missing key fails the turn before anything is saved, with a message the user can act on', async () => {
  recordingFactory();
  const chatClient = createFakeChatClient({ stored: [] });
  const { app } = buildApp({
    chatClient,
    settingsFor: async () => settings({ auto: ANTHROPIC }, { openai: 'sk-openai-123456789' }),
  });

  const res = await streamTurn(app, { prompt: 'hello', agent: 'auto' });
  assert.equal(res.status, 422);
  assert.equal(JSON.parse(res.body).code, 'PROVIDER_KEY_MISSING');
  assert.match(JSON.parse(res.body).message, /Anthropic API key/);
  assert.equal(
    chatClient.saved.length,
    0,
    'the user message was not saved for a turn that cannot run',
  );
});

test('if the settings cannot be loaded the turn fails instead of quietly switching models', async () => {
  const chatClient = createFakeChatClient({ stored: [] });
  const { app } = buildApp({
    chatClient,
    settingsFor: async () => {
      throw new AppError(502, 'The auth service is unavailable', { code: 'UPSTREAM_UNAVAILABLE' });
    },
  });
  const res = await streamTurn(app, { prompt: 'hello', agent: 'chat' });
  assert.equal(res.status, 503);
  assert.equal(JSON.parse(res.body).code, 'LLM_SETTINGS_UNAVAILABLE');
  assert.equal(chatClient.saved.length, 0);
});

test('a user without any settings is unaffected', async () => {
  overrideModel('*', createFakeModel({ words: ['plain'] }));
  const seen = recordingFactory();
  const { app } = buildApp({ settingsFor: async () => ({ keys: {}, models: {} }) });
  const res = await streamTurn(app, { prompt: 'hello', agent: 'chat' });
  assert.ok(parseSSE(res.body).some((e) => e.event === 'done'));
  assert.deepEqual(seen, []);
});

test('a rejected key surfaces as a clear, non-401 error event naming the provider', async () => {
  const rejected = createFakeModel({ reply: () => 'chat' });
  rejected.stream = async () => {
    throw Object.assign(new Error(`401 Incorrect API key provided: ${SECRET}`), { status: 401 });
  };
  recordingFactory(rejected);
  const { app } = buildApp({ settingsFor: async () => settings({ chat: ANTHROPIC }) });

  const res = await streamTurn(app, { prompt: 'hello', agent: 'chat' });
  const failure = parseSSE(res.body).find((e) => e.event === 'error');
  assert.ok(failure, 'the user is told');
  assert.equal(failure.data.code, 'PROVIDER_KEY_INVALID');
  assert.equal(failure.data.status, 422);
  assert.match(failure.data.message, /Anthropic rejected your API key/);
  assert.ok(!res.body.includes(SECRET), 'the key never reaches the stream');
});

test('in a team plan a problem with the user account is reported plainly and the turn halts', async () => {
  const limited = createFakeModel({
    reply: (text) =>
      text.includes('You are the planner')
        ? JSON.stringify({
            steps: [
              { agent: 'chat', task: 'say hello' },
              { agent: 'pdf', task: 'write a document about tea' },
            ],
          })
        : 'chat',
  });
  limited.stream = async () => {
    throw Object.assign(new Error('Rate limit reached for requests'), { status: 429 });
  };
  recordingFactory(limited);
  const chatClient = createFakeChatClient({ stored: [] });
  const { app } = buildApp({
    chatClient,
    settingsFor: async () => settings({ auto: OPENAI }),
  });

  const res = await streamTurn(app, {
    prompt: 'Say hello, then write a pdf about tea',
    agent: 'auto',
  });
  const answer = chatClient.saved.at(-1).content;
  assert.match(answer, /OpenAI is rate limiting your API key/);
  assert.doesNotMatch(answer, /I could not finish the Chat step/);
  assert.ok(!parseSSE(res.body).some((e) => e.event === 'error'));
});

test('the key never appears in logs, the stream, or saved messages', async () => {
  const logs = [];
  const logger = {
    error: (...args) => logs.push(args),
    warn: (...args) => logs.push(args),
    info: (...args) => logs.push(args),
  };
  recordingFactory();
  const chatClient = createFakeChatClient({ stored: [] });
  const { app } = buildApp({
    logger,
    chatClient,
    settingsFor: async () => settings({ auto: ANTHROPIC }),
  });

  const res = await streamTurn(app, {
    prompt: 'Say hello, then write a pdf about tea',
    agent: 'auto',
  });
  assert.ok(!res.body.includes(SECRET));
  assert.ok(!JSON.stringify(chatClient.saved).includes(SECRET));
  assert.ok(!JSON.stringify(logs, (_k, v) => (v instanceof Error ? v.stack : v)).includes(SECRET));
});

test('the title is written by the user own model too', async () => {
  const seen = recordingFactory(
    createFakeModel({
      reply: (text) => (text.includes('title') ? 'Hello title' : 'chat'),
      words: ['Hi'],
    }),
  );
  const chatClient = createFakeChatClient({ stored: [] });
  const { app } = buildApp({ chatClient, settingsFor: async () => settings({ chat: OPENAI }) });

  const res = await streamTurn(app, { prompt: 'hello', agent: 'chat' });
  const title = parseSSE(res.body).find((e) => e.event === 'title');
  assert.ok(title, 'a title was generated');
  assert.ok(seen.some((call) => call.role === 'title' && call.provider === 'openai'));
});
