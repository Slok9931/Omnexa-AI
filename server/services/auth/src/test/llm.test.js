import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import User from '../models/user.model.js';
import { createKeyVault, keyHint } from '../llmVault.js';
import { checkProviderKey } from '../llmProviders.js';
import { AppError } from '../../../../shared/errors.js';
import { LLM_PROVIDERS, LLM_SLOTS, MODEL_ID_PATTERN } from '../../../../shared/llm.js';
import { AGENT_CHOICES } from '../../../../shared/agents.js';

const silent = { error() {}, warn() {}, info() {} };
const INTERNAL = 'i'.repeat(20);
const SECRET = 's3cret-'.repeat(8);
const OPENAI_KEY = 'sk-proj-OPENAI-PLAINTEXT-9876';
const ANTHROPIC_KEY = 'sk-ant-ANTHROPIC-PLAINTEXT-4321';

// ---------------------------------------------------------------------------
// Vault
// ---------------------------------------------------------------------------

test('without a secret there is no vault, so the feature is off', () => {
  assert.equal(createKeyVault(undefined), null);
  assert.equal(createKeyVault(''), null);
});

test('the vault round-trips, and sealing is randomised', () => {
  const vault = createKeyVault(SECRET);
  const a = vault.seal(OPENAI_KEY);
  const b = vault.seal(OPENAI_KEY);
  assert.notEqual(a, b, 'a fresh IV per value');
  assert.ok(!a.includes(OPENAI_KEY));
  assert.match(a, /^v1\./);
  assert.equal(vault.open(a), OPENAI_KEY);
  assert.equal(vault.open(vault.seal('ключ-🔑')), 'ключ-🔑', 'any text survives');
});

test('a tampered value, a wrong secret and garbage all fail loudly', () => {
  const vault = createKeyVault(SECRET);
  const sealed = vault.seal(OPENAI_KEY);
  const parts = sealed.split('.');
  const flipped = `${parts[0]}.${parts[1]}.${parts[2]}.${parts[3].slice(0, -2)}AA`;
  assert.throws(() => vault.open(flipped));
  assert.throws(() => createKeyVault('another-secret-'.repeat(4)).open(sealed));
  assert.throws(() => vault.open('not-sealed'));
  assert.throws(() => vault.open(undefined));
  assert.throws(() => vault.open('v2.a.b.c'));
});

test('a key hint reveals only the last four characters', () => {
  assert.equal(keyHint('sk-proj-abcdef1234'), '…1234');
});

test('the secret is optional but must be long when given; an empty value counts as unset', () => {
  const base = { MONGODB_URI: 'mongodb://x' };
  assert.equal(loadConfig({ ...base }).KEY_ENCRYPTION_SECRET, undefined);
  assert.equal(loadConfig({ ...base, KEY_ENCRYPTION_SECRET: '' }).KEY_ENCRYPTION_SECRET, undefined);
  assert.equal(
    loadConfig({ ...base, KEY_ENCRYPTION_SECRET: SECRET }).KEY_ENCRYPTION_SECRET,
    SECRET,
  );
  assert.throws(
    () => loadConfig({ ...base, KEY_ENCRYPTION_SECRET: 'short' }),
    /KEY_ENCRYPTION_SECRET/,
  );
});

// ---------------------------------------------------------------------------
// Shared vocabulary and schema
// ---------------------------------------------------------------------------

test('every agent choice, Auto included, can have a model slot', () => {
  assert.deepEqual(LLM_SLOTS, AGENT_CHOICES);
  assert.ok(LLM_SLOTS.includes('auto'));
});

test('model ids accept real-world shapes and reject anything that could be a URL or injection', () => {
  for (const ok of [
    'gpt-4o',
    'claude-sonnet-5-5',
    'gemini-2.5-flash',
    'anthropic/claude-3.5-sonnet:beta',
    'deepseek/deepseek-chat',
    'o3-mini',
    'ft:gpt-4o-mini:acme::AbC123',
    'meta-llama/llama-3.1-8b-instruct:free',
  ]) {
    assert.match(ok, MODEL_ID_PATTERN, ok);
  }
  for (const bad of [
    '',
    ' gpt',
    'gpt 4',
    'http://evil.test/x',
    '../x',
    'a'.repeat(101),
    '$(x)',
    'a;b',
    '-x',
  ]) {
    assert.doesNotMatch(bad, MODEL_ID_PATTERN, bad);
  }
});

test('the user schema keeps the sealed keys out of every default query', () => {
  const path = User.schema.path('llm');
  assert.equal(path.options.select, false, 'llm is only returned when asked for with +llm');
  assert.equal(User.schema.path('preferences.llm'), undefined, 'and it is not part of preferences');
  assert.ok(User.schema.path('llm.keys.openai'));
  assert.ok(User.schema.path('llm.models.auto.provider'));
  for (const provider of LLM_PROVIDERS) assert.ok(User.schema.path(`llm.keys.${provider}`));
});

// ---------------------------------------------------------------------------
// Provider checks (no network: fetch is stubbed)
// ---------------------------------------------------------------------------

const reply = (status, body = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  json: async () => body,
});

const stubFetch = (handler) => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), headers: options?.headers ?? {} });
    return handler(String(url), options);
  };
  return { fetchImpl, calls };
};

test('OpenAI: a good key lists only chat models; the key goes in a header, never the URL', async () => {
  const { fetchImpl, calls } = stubFetch(() =>
    reply(200, {
      data: [
        { id: 'gpt-4o' },
        { id: 'o3-mini' },
        { id: 'text-embedding-3-small' },
        { id: 'whisper-1' },
        { id: 'gpt-image-1' },
        { id: 'dall-e-3' },
      ],
    }),
  );
  const { models } = await checkProviderKey('openai', OPENAI_KEY, { fetchImpl });
  assert.deepEqual(models, ['gpt-4o', 'o3-mini']);
  assert.equal(calls[0].url, 'https://api.openai.com/v1/models?limit=1000');
  assert.equal(calls[0].headers.Authorization, `Bearer ${OPENAI_KEY}`);
  assert.ok(!calls[0].url.includes(OPENAI_KEY));
});

test('Anthropic: sends its own auth headers and lists models', async () => {
  const { fetchImpl, calls } = stubFetch(() =>
    reply(200, { data: [{ id: 'claude-sonnet-5-5' }, { id: 'claude-haiku-5-5' }] }),
  );
  const { models } = await checkProviderKey('anthropic', ANTHROPIC_KEY, { fetchImpl });
  assert.deepEqual(models, ['claude-haiku-5-5', 'claude-sonnet-5-5']);
  assert.match(calls[0].url, /^https:\/\/api\.anthropic\.com\/v1\/models/);
  assert.equal(calls[0].headers['x-api-key'], ANTHROPIC_KEY);
  assert.ok(calls[0].headers['anthropic-version']);
});

test('Google: only generateContent Gemini models, key in a header, and a 400 means a bad key', async () => {
  const good = stubFetch(() =>
    reply(200, {
      models: [
        { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/embedding-001', supportedGenerationMethods: ['embedContent'] },
        { name: 'models/text-bison', supportedGenerationMethods: ['generateText'] },
      ],
    }),
  );
  const { models } = await checkProviderKey('google', 'AIza-test-key-123', good);
  assert.deepEqual(models, ['gemini-2.5-flash']);
  assert.equal(good.calls[0].headers['x-goog-api-key'], 'AIza-test-key-123');
  assert.ok(!good.calls[0].url.includes('AIza'), 'never in the query string');

  await assert.rejects(
    () =>
      checkProviderKey(
        'google',
        'bad-key-12345',
        stubFetch(() => reply(400)),
      ),
    (error) => error.status === 422 && error.code === 'PROVIDER_KEY_INVALID',
  );
});

test('OpenRouter: validates against the authenticated endpoint, and a failed listing does not fail the key', async () => {
  const ok = stubFetch((url) =>
    url.endsWith('/auth/key')
      ? reply(200, { data: {} })
      : reply(200, { data: [{ id: 'openai/gpt-4o' }] }),
  );
  assert.deepEqual((await checkProviderKey('openrouter', 'sk-or-test-123', ok)).models, [
    'openai/gpt-4o',
  ]);
  assert.equal(ok.calls[0].url, 'https://openrouter.ai/api/v1/auth/key');

  const listingDown = stubFetch((url) => (url.endsWith('/auth/key') ? reply(200, {}) : reply(500)));
  assert.deepEqual(
    (await checkProviderKey('openrouter', 'sk-or-test-123', listingDown)).models,
    [],
  );

  await assert.rejects(
    () =>
      checkProviderKey(
        'openrouter',
        'sk-or-bad-1234',
        stubFetch(() => reply(401)),
      ),
    (error) => error.code === 'PROVIDER_KEY_INVALID',
  );
});

test('rejected, unreachable and broken providers are told apart', async () => {
  for (const provider of LLM_PROVIDERS) {
    await assert.rejects(
      () =>
        checkProviderKey(
          provider,
          'sk-bad-12345678',
          stubFetch(() => reply(401)),
        ),
      (error) => error.status === 422 && error.code === 'PROVIDER_KEY_INVALID',
      provider,
    );
  }
  await assert.rejects(
    () =>
      checkProviderKey(
        'openai',
        'sk-x-12345678',
        stubFetch(() => reply(503)),
      ),
    (error) => error.status === 502 && error.code === 'PROVIDER_UNAVAILABLE',
  );
  await assert.rejects(
    () =>
      checkProviderKey('openai', 'sk-x-12345678', {
        fetchImpl: async () => {
          throw new Error('ECONNRESET');
        },
      }),
    (error) => error.status === 502 && error.code === 'PROVIDER_UNAVAILABLE',
  );
  await assert.rejects(
    () =>
      checkProviderKey(
        'evil',
        'x',
        stubFetch(() => reply(200)),
      ),
    (e) => e.status === 400,
  );
});

test('only fixed provider hosts are ever contacted', async () => {
  const hosts = new Set();
  for (const provider of LLM_PROVIDERS) {
    const { fetchImpl, calls } = stubFetch(() => reply(200, {}));
    await checkProviderKey(provider, 'sk-test-12345678', { fetchImpl });
    for (const call of calls) hosts.add(new URL(call.url).host);
  }
  assert.deepEqual([...hosts].sort(), [
    'api.anthropic.com',
    'api.openai.com',
    'generativelanguage.googleapis.com',
    'openrouter.ai',
  ]);
});

// ---------------------------------------------------------------------------
// HTTP API, against an in-memory user store that mimics `select: false`
// ---------------------------------------------------------------------------

const createStore = (users = { u1: {}, u2: {} }) => {
  const data = structuredClone(users);
  const writes = [];
  const User = {
    data,
    writes,
    findById: (id) => ({
      select: (fields) => ({
        lean: async () => {
          if (!data[id]) return null;
          const { llm, ...rest } = data[id];
          // Like Mongoose: `llm` is `select: false`, so only an explicit +llm returns it.
          return String(fields).includes('+llm') ? { ...rest, llm } : { ...rest };
        },
      }),
    }),
    findByIdAndUpdate: (id, update) => ({
      select: (fields) => ({
        lean: async () => {
          if (!data[id]) return null;
          writes.push(update);
          for (const [path, value] of Object.entries(update.$set))
            data[id][path] = structuredClone(value);
          const { llm, ...rest } = data[id];
          return String(fields).includes('+llm') ? { ...rest, llm } : { ...rest };
        },
      }),
    }),
  };
  return User;
};

const build = ({ users, vault = createKeyVault(SECRET), checkKey } = {}) => {
  const store = createStore(users);
  const checked = [];
  const app = createApp({
    config: { NODE_ENV: 'test', COOKIE_SAMESITE: 'lax', INTERNAL_API_KEY: INTERNAL },
    logger: silent,
    User: store,
    redis: { set: async () => 1, del: async () => 1 },
    getFirebaseAuth: () => ({}),
    vault,
    checkKey:
      checkKey ??
      (async (provider, key) => {
        checked.push({ provider, key });
        return { models: ['m-1', 'm-2'] };
      }),
  });
  return { app, store, checked };
};

const as = (app, user = 'u1') => ({
  get: (url) => request(app).get(url).set('x-internal-key', INTERNAL).set('x-user-id', user),
  put: (url) => request(app).put(url).set('x-internal-key', INTERNAL).set('x-user-id', user),
  post: (url) => request(app).post(url).set('x-internal-key', INTERNAL).set('x-user-id', user),
});

test('a fresh account has nothing connected', async () => {
  const { app } = build();
  const res = await as(app).get('/preferences/llm');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { enabled: true, keys: {}, models: {} });
  assert.equal(res.headers['cache-control'], 'no-store');
});

test('saving keys and models: the answer shows a hint, never the key, and the database holds only ciphertext', async () => {
  const { app, store } = build();
  const res = await as(app)
    .put('/preferences/llm')
    .send({
      keys: { openai: OPENAI_KEY, anthropic: ANTHROPIC_KEY },
      models: {
        auto: { provider: 'anthropic', model: 'claude-sonnet-5-5' },
        coding: { provider: 'openai', model: 'gpt-4o' },
      },
    });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.keys, {
    openai: { connected: true, hint: '…9876' },
    anthropic: { connected: true, hint: '…4321' },
  });
  assert.deepEqual(res.body.models, {
    auto: { provider: 'anthropic', model: 'claude-sonnet-5-5' },
    coding: { provider: 'openai', model: 'gpt-4o' },
  });

  const body = JSON.stringify(res.body);
  assert.ok(!body.includes(OPENAI_KEY) && !body.includes(ANTHROPIC_KEY));

  const stored = JSON.stringify(store.data.u1);
  assert.ok(!stored.includes(OPENAI_KEY) && !stored.includes(ANTHROPIC_KEY), 'sealed at rest');
  assert.match(store.data.u1.llm.keys.openai, /^v1\./);

  const again = await as(app).get('/preferences/llm');
  assert.deepEqual(again.body, res.body);
  assert.ok(!JSON.stringify(again.body).includes('PLAINTEXT'));
});

test('the ordinary preferences route never returns the stored keys', async () => {
  const vault = createKeyVault(SECRET);
  const { app } = build({
    users: {
      u1: {
        preferences: { defaultAgent: 'chat' },
        llm: {
          keys: { openai: vault.seal(OPENAI_KEY) },
          models: { chat: { provider: 'openai', model: 'gpt-4o' } },
        },
      },
    },
  });
  const res = await as(app).get('/preferences');
  assert.equal(res.status, 200);
  const body = JSON.stringify(res.body);
  assert.ok(!body.includes('llm') && !body.includes('keys') && !body.includes('v1.'));
  assert.ok(!body.includes(OPENAI_KEY));
});

test('a model needs a key for its provider', async () => {
  const { app } = build();
  const res = await as(app)
    .put('/preferences/llm')
    .send({ models: { chat: { provider: 'openai', model: 'gpt-4o' } } });
  assert.equal(res.status, 422);
  assert.equal(res.body.code, 'LLM_KEY_REQUIRED');
});

test('a key and its model can be sent together, and an update merges rather than replaces', async () => {
  const { app } = build();
  await as(app)
    .put('/preferences/llm')
    .send({
      keys: { openai: OPENAI_KEY },
      models: { chat: { provider: 'openai', model: 'gpt-4o' } },
    });
  const res = await as(app)
    .put('/preferences/llm')
    .send({
      keys: { anthropic: ANTHROPIC_KEY },
      models: { pdf: { provider: 'anthropic', model: 'claude-x' } },
    });
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.body.keys).sort(), ['anthropic', 'openai']);
  assert.deepEqual(Object.keys(res.body.models).sort(), ['chat', 'pdf']);
});

test('null clears a slot, and removing a key takes the models that used it along', async () => {
  const { app, store } = build();
  await as(app)
    .put('/preferences/llm')
    .send({
      keys: { openai: OPENAI_KEY, anthropic: ANTHROPIC_KEY },
      models: {
        auto: { provider: 'openai', model: 'gpt-4o' },
        chat: { provider: 'anthropic', model: 'claude-x' },
        pdf: { provider: 'openai', model: 'gpt-4o-mini' },
      },
    });

  const cleared = await as(app)
    .put('/preferences/llm')
    .send({ models: { chat: null } });
  assert.deepEqual(Object.keys(cleared.body.models).sort(), ['auto', 'pdf']);

  const removed = await as(app)
    .put('/preferences/llm')
    .send({ keys: { openai: null } });
  assert.deepEqual(Object.keys(removed.body.keys), ['anthropic']);
  assert.deepEqual(removed.body.models, {}, 'models that needed the removed key are gone');
  assert.equal(store.data.u1.llm.keys.openai, undefined);
});

test('input is validated strictly', async () => {
  const { app } = build();
  const put = (body) => as(app).put('/preferences/llm').send(body);
  assert.equal((await put({})).status, 400);
  assert.equal((await put({ keys: {} })).status, 400);
  assert.equal((await put({ keys: { cohere: OPENAI_KEY } })).status, 400, 'unknown provider');
  assert.equal((await put({ keys: { openai: 'short' } })).status, 400);
  assert.equal((await put({ keys: { openai: 'k'.repeat(401) } })).status, 400);
  assert.equal((await put({ keys: { openai: 123456789 } })).status, 400);
  assert.equal(
    (await put({ models: { hacker: { provider: 'openai', model: 'gpt-4o' } } })).status,
    400,
    'unknown slot',
  );
  assert.equal(
    (await put({ models: { chat: { provider: 'openai', model: 'http://evil.test' } } })).status,
    400,
  );
  assert.equal(
    (await put({ models: { chat: { provider: 'openai', model: 'gpt 4' } } })).status,
    400,
  );
  assert.equal(
    (await put({ models: { chat: { provider: 'openai', model: 'gpt-4o', baseUrl: 'http://x' } } }))
      .status,
    400,
  );
  assert.equal((await put({ role: 'admin' })).status, 400);
});

test('each user only ever sees their own settings', async () => {
  const { app } = build();
  await as(app, 'u1')
    .put('/preferences/llm')
    .send({ keys: { openai: OPENAI_KEY } });
  const other = await as(app, 'u2').get('/preferences/llm');
  assert.deepEqual(other.body.keys, {});
  const internal = await as(app, 'u2').get('/internal/llm');
  assert.deepEqual(internal.body, { keys: {}, models: {} });
});

test('the routes require the internal key and a user', async () => {
  const { app } = build();
  for (const [method, url] of [
    ['get', '/preferences/llm'],
    ['put', '/preferences/llm'],
    ['post', '/preferences/llm/test'],
    ['get', '/internal/llm'],
  ]) {
    assert.equal((await request(app)[method](url)).status, 401, `${method} ${url} without the key`);
    assert.equal(
      (await request(app)[method](url).set('x-internal-key', INTERNAL)).status,
      401,
      `${method} ${url} without a user`,
    );
    assert.equal(
      (await request(app)[method](url).set('x-internal-key', 'x'.repeat(20)).set('x-user-id', 'u1'))
        .status,
      401,
      `${method} ${url} with a wrong key`,
    );
  }
});

test('the internal route hands the agent the decrypted keys and only usable model choices', async () => {
  const { app } = build();
  await as(app)
    .put('/preferences/llm')
    .send({
      keys: { openai: OPENAI_KEY, anthropic: ANTHROPIC_KEY },
      models: { auto: { provider: 'anthropic', model: 'claude-sonnet-5-5' } },
    });
  const res = await as(app).get('/internal/llm');
  assert.equal(res.status, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.deepEqual(res.body, {
    keys: { openai: OPENAI_KEY, anthropic: ANTHROPIC_KEY },
    models: { auto: { provider: 'anthropic', model: 'claude-sonnet-5-5' } },
  });
});

test('a key sealed under an old secret is reported as unreadable and is not used', async () => {
  const old = createKeyVault('an-older-secret-'.repeat(4));
  const { app } = build({
    users: {
      u1: {
        llm: {
          keys: { openai: old.seal(OPENAI_KEY) },
          models: { chat: { provider: 'openai', model: 'gpt-4o' } },
        },
      },
    },
  });
  const view = await as(app).get('/preferences/llm');
  assert.deepEqual(view.body.keys, { openai: { connected: false, unreadable: true } });
  assert.deepEqual(view.body.models, {});
  // The agent still hears about the choice (without a key) so it can say "re-enter your key"
  // instead of quietly running the request on a free model.
  const internal = await as(app).get('/internal/llm');
  assert.deepEqual(internal.body, {
    keys: {},
    models: { chat: { provider: 'openai', model: 'gpt-4o' } },
  });
});

test('without KEY_ENCRYPTION_SECRET the feature reports itself off and changes nothing', async () => {
  const { app, store } = build({ vault: null });
  const view = await as(app).get('/preferences/llm');
  assert.deepEqual(view.body, { enabled: false, keys: {}, models: {} });

  const put = await as(app)
    .put('/preferences/llm')
    .send({ keys: { openai: OPENAI_KEY } });
  assert.equal(put.status, 503);
  assert.equal(put.body.code, 'LLM_SETTINGS_DISABLED');
  assert.equal(
    (await as(app).post('/preferences/llm/test').send({ provider: 'openai', apiKey: OPENAI_KEY }))
      .status,
    503,
  );
  assert.deepEqual((await as(app).get('/internal/llm')).body, { keys: {}, models: {} });
  assert.equal(store.writes.length, 0);
});

test('testing a key: a typed key is checked as given, and a saved one is checked when none is typed', async () => {
  const { app, checked } = build();
  const typed = await as(app)
    .post('/preferences/llm/test')
    .send({ provider: 'openai', apiKey: ` ${OPENAI_KEY} ` });
  assert.equal(typed.status, 200);
  assert.deepEqual(typed.body, {
    ok: true,
    provider: 'openai',
    models: ['m-1', 'm-2'],
    imageModels: [],
  });
  assert.deepEqual(checked.at(-1), { provider: 'openai', key: OPENAI_KEY }, 'trimmed');

  const none = await as(app).post('/preferences/llm/test').send({ provider: 'anthropic' });
  assert.equal(none.status, 422);
  assert.equal(none.body.code, 'LLM_KEY_REQUIRED');

  await as(app)
    .put('/preferences/llm')
    .send({ keys: { anthropic: ANTHROPIC_KEY } });
  const saved = await as(app).post('/preferences/llm/test').send({ provider: 'anthropic' });
  assert.equal(saved.status, 200);
  assert.deepEqual(checked.at(-1), { provider: 'anthropic', key: ANTHROPIC_KEY });
  assert.ok(!JSON.stringify(saved.body).includes(ANTHROPIC_KEY));
});

test('testing a key reports a rejected key as 422 and validates its input', async () => {
  const { app } = build({
    checkKey: async () => {
      throw new AppError(422, 'OpenAI rejected that API key.', { code: 'PROVIDER_KEY_INVALID' });
    },
  });
  const res = await as(app)
    .post('/preferences/llm/test')
    .send({ provider: 'openai', apiKey: OPENAI_KEY });
  assert.equal(res.status, 422);
  assert.equal(res.body.code, 'PROVIDER_KEY_INVALID');
  assert.equal(
    (await as(app).post('/preferences/llm/test').send({ provider: 'nope', apiKey: OPENAI_KEY }))
      .status,
    400,
  );
  assert.equal(
    (await as(app).post('/preferences/llm/test').send({ apiKey: OPENAI_KEY })).status,
    400,
  );
  assert.equal(
    (await as(app).post('/preferences/llm/test').send({ provider: 'openai', url: 'http://x' }))
      .status,
    400,
  );
});

test('an error response never echoes a submitted key', async () => {
  const { app } = build();
  const res = await as(app)
    .put('/preferences/llm')
    .send({
      keys: { openai: OPENAI_KEY },
      models: { chat: { provider: 'anthropic', model: 'x' } },
    });
  assert.equal(res.status, 422);
  assert.ok(!JSON.stringify(res.body).includes(OPENAI_KEY));
});

test('the Image agent only accepts providers that can draw: a free image service must never stand in for a paid model', async () => {
  const { app } = build();
  await as(app)
    .put('/preferences/llm')
    .send({
      keys: { anthropic: ANTHROPIC_KEY, openai: OPENAI_KEY, google: 'AIza-google-key-12345' },
    });

  const refused = await as(app)
    .put('/preferences/llm')
    .send({ models: { image: { provider: 'anthropic', model: 'claude-x' } } });
  assert.equal(refused.status, 422);
  assert.equal(refused.body.code, 'LLM_PROVIDER_CANNOT_CREATE');
  assert.match(refused.body.message, /Anthropic cannot create images/);
  assert.match(refused.body.message, /OpenAI/);

  for (const provider of ['openai', 'google']) {
    const ok = await as(app)
      .put('/preferences/llm')
      .send({ models: { image: { provider, model: 'some-image-model' } } });
    assert.equal(ok.status, 200, provider);
  }
});

test('PDF and PPT accept any provider: where the provider cannot build the file, its model still writes it', async () => {
  const { app } = build();
  await as(app)
    .put('/preferences/llm')
    .send({ keys: { google: 'AIza-google-key-12345', anthropic: ANTHROPIC_KEY } });
  for (const slot of ['pdf', 'ppt']) {
    for (const provider of ['google', 'anthropic']) {
      const res = await as(app)
        .put('/preferences/llm')
        .send({ models: { [slot]: { provider, model: 'any-model' } } });
      assert.equal(res.status, 200, `${slot}/${provider}`);
    }
  }
});

test('Auto and every other agent accept any provider', async () => {
  const { app } = build();
  await as(app)
    .put('/preferences/llm')
    .send({ keys: { anthropic: ANTHROPIC_KEY } });
  for (const slot of LLM_SLOTS.filter((s) => s !== 'image')) {
    const res = await as(app)
      .put('/preferences/llm')
      .send({ models: { [slot]: { provider: 'anthropic', model: 'claude-x' } } });
    assert.equal(res.status, 200, slot);
  }
});

test('key tests also list the image models an account can use', async () => {
  const body = {
    data: [
      { id: 'gpt-5.5' },
      { id: 'gpt-image-2.5' },
      { id: 'chatgpt-image-latest' },
      { id: 'text-embedding-3-large' },
    ],
  };
  const openai = await checkProviderKey(
    'openai',
    'sk-test-12345678',
    stubFetch(() => reply(200, body)),
  );
  assert.deepEqual(openai.models, ['gpt-5.5']);
  assert.deepEqual(openai.imageModels, ['chatgpt-image-latest', 'gpt-image-2.5']);

  const google = await checkProviderKey(
    'google',
    'AIza-test-12345',
    stubFetch(() =>
      reply(200, {
        models: [
          { name: 'models/gemini-chat', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-photo-image', supportedGenerationMethods: ['generateContent'] },
        ],
      }),
    ),
  );
  assert.deepEqual(google.models, ['gemini-chat']);
  assert.deepEqual(google.imageModels, ['gemini-photo-image']);

  const router = await checkProviderKey(
    'openrouter',
    'sk-or-test-12345',
    stubFetch((url) =>
      url.endsWith('/auth/key')
        ? reply(200, {})
        : reply(200, {
            data: [
              { id: 'a/chat', architecture: { output_modalities: ['text'] } },
              { id: 'b/image', architecture: { output_modalities: ['image'] } },
              { id: 'c/both', architecture: { output_modalities: ['text', 'image'] } },
            ],
          }),
    ),
  );
  assert.deepEqual(router.models, ['a/chat', 'c/both']);
  assert.deepEqual(router.imageModels, ['b/image', 'c/both']);

  const anthropic = await checkProviderKey(
    'anthropic',
    'sk-ant-12345678',
    stubFetch(() => reply(200, { data: [{ id: 'claude-x' }] })),
  );
  assert.deepEqual(anthropic.imageModels, []);
});
