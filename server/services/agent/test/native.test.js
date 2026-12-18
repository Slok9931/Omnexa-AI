import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { graph } from '../graph/graph.js';
import { createTurnService } from '../services/turn.service.js';
import { setUploadHandler } from '../config/cloudinary.js';
import { setImageGenerator } from '../utils/imageGen.js';
import { setSearchTool } from '../config/tavily.js';
import { clearMemoryCache } from '../utils/memory.js';
import { createCollector, runWithUsage } from '../utils/usage.js';
import { decideRoute } from '../graph/router.js';
import {
  clearModelCache,
  clearModelOverrides,
  freeModelsBuilt,
  overrideModel,
  selectUserLlm,
  setUserModelFactory,
} from '../config/llmModels.js';
import {
  generateNativeDocument,
  generateNativeImage,
  looksLike,
  setNativeFetch,
} from '../utils/nativeFiles.js';
import { createFakeChatClient, createFakeModel, parseSSE, CONVO } from './helpers.js';

/**
 * Files made by the user's own model, and each agent running on the model chosen for it.
 * Provider calls are stubbed with the request/response shapes from the providers' docs.
 */

const KEYS = {
  anthropic: 'sk-ant-NATIVE-SECRET-1111',
  openai: 'sk-openai-NATIVE-SECRET-2222',
  google: 'AIza-NATIVE-SECRET-3333',
  openrouter: 'sk-or-NATIVE-SECRET-4444',
};
const choice = (provider, model) =>
  Object.freeze(Object.defineProperty({ provider, model }, 'apiKey', { value: KEYS[provider] }));

const PDF_BYTES = Buffer.from('%PDF-1.7\n% provider made this pdf\n%%EOF');
const PPTX_BYTES = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  Buffer.from('ppt/slides/slide1.xml'),
]);
const DOCX_BYTES = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  Buffer.from('word/document.xml'),
]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

const silent = { error() {}, warn() {}, info() {} };
const FREE_ENV = ['GROQ_API_KEY', 'OPENROUTER_API_KEY'];
const savedEnv = {};

beforeEach(() => {
  for (const name of FREE_ENV) {
    if (!(name in savedEnv)) savedEnv[name] = process.env[name];
    delete process.env[name];
  }
  clearModelOverrides();
  clearModelCache();
  clearMemoryCache();
  setUserModelFactory(null);
  setNativeFetch(null);
  setUploadHandler(null);
  setImageGenerator(null);
  setSearchTool(null);
  delete process.env.ANTHROPIC_CODE_EXECUTION_TOOL;
});
after(() => {
  for (const name of FREE_ENV) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
  setUserModelFactory(null);
  setNativeFetch(null);
  setUploadHandler(null);
  setImageGenerator(null);
  clearModelCache();
});

/** A stand-in for the network: routes by URL, records every call, and refuses anything unexpected. */
const network = (routes) => {
  const calls = [];
  setNativeFetch(async (url, options = {}) => {
    const call = {
      url: String(url),
      method: options.method ?? 'GET',
      headers: options.headers ?? {},
      body: options.body ? JSON.parse(options.body) : undefined,
    };
    calls.push(call);
    for (const [matches, answer] of routes) {
      if (matches(call)) {
        const result = typeof answer === 'function' ? await answer(call, calls.length) : answer;
        if (result instanceof Response) return result;
        if (Buffer.isBuffer(result)) return new Response(result, { status: 200 });
        return new Response(JSON.stringify(result.body ?? result), {
          status: result.status ?? 200,
        });
      }
    }
    throw new Error(`unexpected request: ${call.method} ${call.url}`);
  });
  return calls;
};
const at = (pattern, method) => (call) =>
  pattern.test(call.url) && (!method || call.method === method);

const reject = (status, message) => ({ status, body: { error: { message } } });

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------

test('OpenAI image: documented request, base64 answer, and no response_format (GPT image models refuse it)', async () => {
  const calls = network([
    [
      at(/api\.openai\.com\/v1\/images\/generations/),
      { data: [{ b64_json: PNG.toString('base64') }] },
    ],
  ]);
  const image = await generateNativeImage({
    choice: choice('openai', 'gpt-image-x'),
    prompt: 'a red fox',
  });
  assert.deepEqual(image, PNG);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers.authorization, `Bearer ${KEYS.openai}`);
  assert.deepEqual(calls[0].body, { model: 'gpt-image-x', prompt: 'a red fox', n: 1 });
});

test('Google image: Gemini image models via generateContent, key in a header never the URL', async () => {
  const calls = network([
    [
      at(/:generateContent$/),
      {
        candidates: [
          {
            content: {
              parts: [
                { text: 'here' },
                { inlineData: { mimeType: 'image/png', data: PNG.toString('base64') } },
              ],
            },
          },
        ],
      },
    ],
  ]);
  const image = await generateNativeImage({
    choice: choice('google', 'gemini-img'),
    prompt: 'a cat',
  });
  assert.deepEqual(image, PNG);
  assert.equal(
    calls[0].url,
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-img:generateContent',
  );
  assert.equal(calls[0].headers['x-goog-api-key'], KEYS.google);
  assert.ok(!calls[0].url.includes('AIza'));
  assert.deepEqual(calls[0].body.generationConfig.responseModalities, ['TEXT', 'IMAGE']);
  assert.equal(calls[0].body.contents[0].parts[0].text, 'a cat');
});

test('Google image: snake_case answers work, Imagen uses predict, and a text-only answer is a clear failure', async () => {
  network([
    [
      at(/:generateContent$/),
      {
        candidates: [
          {
            content: {
              parts: [{ inline_data: { mime_type: 'image/png', data: PNG.toString('base64') } }],
            },
          },
        ],
      },
    ],
  ]);
  assert.deepEqual(
    await generateNativeImage({ choice: choice('google', 'gemini-img'), prompt: 'x' }),
    PNG,
  );

  const calls = network([
    [at(/imagen-9:predict$/), { predictions: [{ bytesBase64Encoded: PNG.toString('base64') }] }],
  ]);
  assert.deepEqual(
    await generateNativeImage({ choice: choice('google', 'imagen-9'), prompt: 'x' }),
    PNG,
  );
  assert.deepEqual(calls[0].body, { instances: [{ prompt: 'x' }], parameters: { sampleCount: 1 } });

  network([
    [
      at(/:generateContent$/),
      { candidates: [{ content: { parts: [{ text: 'I cannot draw that' }] } }] },
    ],
  ]);
  await assert.rejects(
    () => generateNativeImage({ choice: choice('google', 'gemini-img'), prompt: 'x' }),
    (error) =>
      error.status === 502 &&
      error.code === 'NATIVE_IMAGE_EMPTY' &&
      /Google Gemini/.test(error.message),
  );
});

test('OpenRouter image: chat completions with image output, falling back to the images endpoint for image-only models', async () => {
  const dataUrl = `data:image/png;base64,${PNG.toString('base64')}`;
  const chat = network([
    [
      at(/\/api\/v1\/chat\/completions$/),
      {
        choices: [
          {
            message: {
              content: 'ok',
              images: [{ type: 'image_url', image_url: { url: dataUrl } }],
            },
          },
        ],
      },
    ],
  ]);
  assert.deepEqual(
    await generateNativeImage({ choice: choice('openrouter', 'google/img'), prompt: 'x' }),
    PNG,
  );
  assert.deepEqual(chat[0].body.modalities, ['image', 'text']);

  const calls = network([
    [at(/chat\/completions$/), reject(400, 'model does not support chat completions')],
    [at(/\/api\/v1\/images$/), { data: [{ b64_json: PNG.toString('base64') }] }],
  ]);
  assert.deepEqual(
    await generateNativeImage({ choice: choice('openrouter', 'black-forest/flux'), prompt: 'x' }),
    PNG,
  );
  assert.deepEqual(
    calls.map((c) => c.url.split('/api/v1/')[1]),
    ['chat/completions', 'images'],
  );

  network([[at(/chat\/completions$/), reject(402, 'no credits')]]);
  await assert.rejects(
    () => generateNativeImage({ choice: choice('openrouter', 'm/x'), prompt: 'x' }),
    (error) => error.status === 402,
  );
});

test('Anthropic has no image model, so asking it for an image is refused', async () => {
  await assert.rejects(
    () => generateNativeImage({ choice: choice('anthropic', 'claude-x'), prompt: 'x' }),
    (error) => error.code === 'PROVIDER_CANNOT_CREATE',
  );
});

test('a provider failure keeps its status for the user-facing mapping, and the key is scrubbed from the text', async () => {
  network([[at(/images\/generations/), reject(401, `Incorrect API key provided: ${KEYS.openai}`)]]);
  await assert.rejects(
    () => generateNativeImage({ choice: choice('openai', 'img'), prompt: 'x' }),
    (error) =>
      error.status === 401 &&
      !error.message.includes(KEYS.openai) &&
      error.message.includes('[key]'),
  );
});

test('a provider timeout becomes a plain message; a user cancel stays a cancel', async () => {
  setNativeFetch(async () => {
    throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
  });
  await assert.rejects(
    () => generateNativeImage({ choice: choice('openai', 'img'), prompt: 'x' }),
    (error) => error.status === 504 && error.code === 'PROVIDER_TIMEOUT',
  );
  setNativeFetch(async () => {
    throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  });
  await assert.rejects(
    () => generateNativeImage({ choice: choice('openai', 'img'), prompt: 'x' }),
    (error) => error.name === 'AbortError',
  );
});

// ---------------------------------------------------------------------------
// PDF and PowerPoint
// ---------------------------------------------------------------------------

const anthropicAnswer = (fileIds, extra = {}) => ({
  stop_reason: 'end_turn',
  content: [
    { type: 'text', text: 'Done.\nTITLE: Tea Guide' },
    {
      type: 'bash_code_execution_tool_result',
      content: {
        type: 'bash_code_execution_result',
        content: fileIds.map((file_id) => ({ type: 'bash_code_execution_output', file_id })),
      },
    },
  ],
  ...extra,
});

test('Anthropic PDF: Skills + code execution, then the file is downloaded and checked', async () => {
  const calls = network([
    [at(/\/v1\/messages$/), anthropicAnswer(['file_abc'])],
    [at(/\/v1\/files\/file_abc\/content$/), PDF_BYTES],
  ]);
  const result = await generateNativeDocument({
    choice: choice('anthropic', 'claude-x'),
    kind: 'pdf',
    prompt: 'write about tea',
  });
  assert.deepEqual(result.buffer, PDF_BYTES);
  assert.match(result.text, /TITLE: Tea Guide/);

  const [create, download] = calls;
  assert.equal(create.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(create.headers['x-api-key'], KEYS.anthropic);
  assert.equal(create.headers['anthropic-version'], '2023-06-01');
  assert.equal(create.body.model, 'claude-x');
  assert.equal(create.body.max_tokens, 16000);
  assert.deepEqual(create.body.container.skills, [
    { type: 'anthropic', skill_id: 'pdf', version: 'latest' },
  ]);
  assert.deepEqual(create.body.tools, [
    { type: 'code_execution_20260521', name: 'code_execution' },
  ]);
  assert.deepEqual(create.body.messages, [{ role: 'user', content: 'write about tea' }]);
  assert.equal(download.url, 'https://api.anthropic.com/v1/files/file_abc/content');
  assert.equal(download.headers['x-api-key'], KEYS.anthropic);
});

test('Anthropic PowerPoint uses the pptx skill, and the tool version can be overridden', async () => {
  process.env.ANTHROPIC_CODE_EXECUTION_TOOL = 'code_execution_20250825';
  const calls = network([
    [at(/\/v1\/messages$/), anthropicAnswer(['file_p'])],
    [at(/\/files\/file_p\/content$/), PPTX_BYTES],
  ]);
  const result = await generateNativeDocument({
    choice: choice('anthropic', 'claude-x'),
    kind: 'ppt',
    prompt: 'p',
  });
  assert.deepEqual(result.buffer, PPTX_BYTES);
  assert.equal(calls[0].body.container.skills[0].skill_id, 'pptx');
  assert.equal(calls[0].body.tools[0].type, 'code_execution_20250825');
});

test('Anthropic: of several files the one of the right type is delivered, newest first', async () => {
  network([
    [at(/\/v1\/messages$/), anthropicAnswer(['file_chart', 'file_doc'])],
    [at(/file_chart\/content$/), PNG],
    [at(/file_doc\/content$/), PDF_BYTES],
  ]);
  assert.deepEqual(
    (await generateNativeDocument({ choice: choice('anthropic', 'c'), kind: 'pdf', prompt: 'p' }))
      .buffer,
    PDF_BYTES,
  );

  network([
    [at(/\/v1\/messages$/), anthropicAnswer(['file_word'])],
    [at(/file_word\/content$/), DOCX_BYTES],
  ]);
  await assert.rejects(
    () => generateNativeDocument({ choice: choice('anthropic', 'c'), kind: 'ppt', prompt: 'p' }),
    (error) => error.code === 'NATIVE_FILE_MISSING',
    'a Word file is not a presentation',
  );
});

test('Anthropic: a paused run is continued with the container, and a file id that is not safe is never fetched', async () => {
  const calls = network([
    [
      at(/\/v1\/messages$/),
      (call, n) =>
        n === 1
          ? {
              stop_reason: 'pause_turn',
              container: { id: 'cont_1' },
              content: [{ type: 'text', text: 'working' }],
            }
          : anthropicAnswer(['file_ok', '../../etc/passwd']) /* newest is tried first */,
    ],
    [at(/file_ok\/content$/), PDF_BYTES],
  ]);
  const result = await generateNativeDocument({
    choice: choice('anthropic', 'c'),
    kind: 'pdf',
    prompt: 'p',
  });
  assert.deepEqual(result.buffer, PDF_BYTES);
  const messageCalls = calls.filter((c) => /\/v1\/messages$/.test(c.url));
  assert.equal(messageCalls.length, 2);
  assert.equal(messageCalls[1].body.container.id, 'cont_1');
  assert.equal(messageCalls[1].body.messages.length, 2, 'the paused turn is handed back');
  assert.ok(!calls.some((c) => c.url.includes('passwd')));
});

test('Anthropic: a run that makes no file is reported plainly', async () => {
  network([
    [
      at(/\/v1\/messages$/),
      { stop_reason: 'end_turn', content: [{ type: 'text', text: 'I cannot.' }] },
    ],
  ]);
  await assert.rejects(
    () =>
      generateNativeDocument({ choice: choice('anthropic', 'claude-x'), kind: 'pdf', prompt: 'p' }),
    (error) =>
      error.status === 502 &&
      error.code === 'NATIVE_FILE_MISSING' &&
      /Anthropic/.test(error.message) &&
      /claude-x/.test(error.message),
  );
});

const openaiAnswer = ({
  cite = true,
  container = 'cntr_1',
  file = 'cfile_1',
  filename = 'out.pdf',
} = {}) => ({
  output: [
    { type: 'code_interpreter_call', container_id: container, status: 'completed' },
    {
      type: 'message',
      content: [
        {
          type: 'output_text',
          text: 'Ready.\nTITLE: Q3 Review',
          annotations: cite
            ? [
                {
                  type: 'container_file_citation',
                  container_id: container,
                  file_id: file,
                  filename,
                },
              ]
            : [],
        },
      ],
    },
  ],
});

test('OpenAI PDF: Responses API with code interpreter, then the cited container file is downloaded', async () => {
  const calls = network([
    [at(/\/v1\/responses$/), openaiAnswer()],
    [at(/\/v1\/containers\/cntr_1\/files\/cfile_1\/content$/), PDF_BYTES],
  ]);
  const result = await generateNativeDocument({
    choice: choice('openai', 'gpt-x'),
    kind: 'pdf',
    prompt: 'make a report',
  });
  assert.deepEqual(result.buffer, PDF_BYTES);
  assert.match(result.text, /TITLE: Q3 Review/);
  assert.equal(calls[0].headers.authorization, `Bearer ${KEYS.openai}`);
  assert.deepEqual(calls[0].body, {
    model: 'gpt-x',
    input: 'make a report',
    tools: [{ type: 'code_interpreter', container: { type: 'auto' } }],
    tool_choice: 'required',
  });
});

test('OpenAI: when the file is made but not cited, the container listing finds it', async () => {
  const calls = network([
    [at(/\/v1\/responses$/), openaiAnswer({ cite: false, filename: 'x.pptx' })],
    [
      at(/\/containers\/cntr_1\/files$/),
      {
        data: [
          { id: 'cfile_old', path: '/mnt/data/a.pptx', created_at: 1 },
          { id: 'cfile_new', path: '/mnt/data/b.pptx', created_at: 5 },
          { id: 'cfile_png', path: '/mnt/data/c.png', created_at: 9 },
        ],
      },
    ],
    [at(/cfile_new\/content$/), PPTX_BYTES],
  ]);
  const result = await generateNativeDocument({
    choice: choice('openai', 'gpt-x'),
    kind: 'ppt',
    prompt: 'p',
  });
  assert.deepEqual(result.buffer, PPTX_BYTES);
  assert.ok(
    calls.some((c) => /cfile_new\/content$/.test(c.url)),
    'the newest matching file',
  );
});

test('OpenAI: a wrong-type file, no file, and unsafe ids are all refused', async () => {
  network([
    [at(/\/v1\/responses$/), openaiAnswer()],
    [at(/content$/), DOCX_BYTES],
  ]);
  await assert.rejects(
    () => generateNativeDocument({ choice: choice('openai', 'g'), kind: 'pdf', prompt: 'p' }),
    (e) => e.code === 'NATIVE_FILE_MISSING',
  );

  const calls = network([
    [at(/\/v1\/responses$/), openaiAnswer({ file: '../secret', container: 'cntr_ok' })],
    [at(/files$/), { data: [] }],
  ]);
  await assert.rejects(
    () => generateNativeDocument({ choice: choice('openai', 'g'), kind: 'pdf', prompt: 'p' }),
    (e) => e.code === 'NATIVE_FILE_MISSING',
  );
  assert.ok(!calls.some((c) => c.url.includes('secret')));
});

test('Google and OpenRouter cannot build PDF or PPT files themselves', async () => {
  for (const provider of ['google', 'openrouter']) {
    await assert.rejects(
      () => generateNativeDocument({ choice: choice(provider, 'm'), kind: 'pdf', prompt: 'p' }),
      (error) => error.code === 'PROVIDER_CANNOT_CREATE',
    );
  }
});

test('an oversized download is refused', async () => {
  network([
    [at(/\/v1\/messages$/), anthropicAnswer(['file_big'])],
    [
      at(/file_big\/content$/),
      () =>
        new Response(PDF_BYTES, {
          status: 200,
          headers: { 'content-length': String(50 * 1024 * 1024) },
        }),
    ],
  ]);
  await assert.rejects(
    () => generateNativeDocument({ choice: choice('anthropic', 'c'), kind: 'pdf', prompt: 'p' }),
    (error) => error.code === 'FILE_TOO_LARGE',
  );
});

test('only the providers fixed hosts are ever contacted, with the key only in headers', async () => {
  const seen = [];
  const all = network([
    [
      (c) => /openai/.test(c.url) && /images/.test(c.url),
      { data: [{ b64_json: PNG.toString('base64') }] },
    ],
    [
      (c) => /googleapis/.test(c.url),
      { candidates: [{ content: { parts: [{ inlineData: { data: PNG.toString('base64') } }] } }] },
    ],
    [
      (c) => /openrouter/.test(c.url),
      {
        choices: [
          {
            message: {
              images: [{ image_url: { url: `data:image/png;base64,${PNG.toString('base64')}` } }],
            },
          },
        ],
      },
    ],
    [at(/anthropic\.com\/v1\/messages/), anthropicAnswer(['f1'])],
    [at(/anthropic\.com\/v1\/files/), PDF_BYTES],
    [at(/openai\.com\/v1\/responses/), openaiAnswer()],
    [at(/containers\/.*content/), PDF_BYTES],
  ]);
  await generateNativeImage({ choice: choice('openai', 'i'), prompt: 'x' });
  await generateNativeImage({ choice: choice('google', 'gemini-img'), prompt: 'x' });
  await generateNativeImage({ choice: choice('openrouter', 'm/i'), prompt: 'x' });
  await generateNativeDocument({ choice: choice('anthropic', 'c'), kind: 'pdf', prompt: 'x' });
  await generateNativeDocument({ choice: choice('openai', 'g'), kind: 'pdf', prompt: 'x' });
  for (const call of all) seen.push(new URL(call.url).host);
  assert.deepEqual([...new Set(seen)].sort(), [
    'api.anthropic.com',
    'api.openai.com',
    'generativelanguage.googleapis.com',
    'openrouter.ai',
  ]);
  for (const call of all) {
    for (const key of Object.values(KEYS)) assert.ok(!call.url.includes(key), 'a key in a URL');
  }
});

test('the file type check reads the bytes, not the name', () => {
  assert.ok(looksLike('pdf', PDF_BYTES));
  assert.ok(!looksLike('pdf', PNG));
  assert.ok(looksLike('ppt', PPTX_BYTES));
  assert.ok(!looksLike('ppt', DOCX_BYTES));
  assert.ok(!looksLike('pdf', Buffer.alloc(0)) && !looksLike('ppt', null));
});

// ---------------------------------------------------------------------------
// End to end through the real graph
// ---------------------------------------------------------------------------

const settings = (models) => ({ keys: { ...KEYS }, models });

const buildApp = ({ settingsFor, chatClient = createFakeChatClient({ stored: [] }) }) => {
  const turns = createTurnService({
    graph,
    logger: silent,
    chatClient,
    authClient: { getPreferences: async () => ({}), getLlmSettings: settingsFor },
  });
  return { app: createApp({ config: { NODE_ENV: 'test' }, logger: silent, turns }), chatClient };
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

const PLANNER = (steps) => JSON.stringify({ steps });

/** Records which model (and key) every chat-model call used, and answers like a planner/agents script. */
const recorder = ({ plan } = {}) => {
  const seen = [];
  setUserModelFactory((llm, role) => {
    seen.push({ provider: llm.provider, model: llm.model, apiKey: llm.apiKey, role });
    return createFakeModel({
      reply: (text) => {
        if (text.includes('You are the planner')) return PLANNER(plan ?? []);
        if (text.includes('You decide whether a web search')) return '{"search": false}';
        if (text.includes('Write a title')) return 'A title';
        if (text.includes('image agent')) return 'a drawn prompt';
        if (text.includes("Omnexa AI's PDF agent")) return 'I would rather not write that.';
        return 'chat';
      },
      words: [`from-${llm.model}`],
    });
  });
  return seen;
};

const captureUploads = () => {
  const uploads = [];
  setUploadHandler((buffer, meta) => {
    uploads.push({ buffer, ...meta });
    return `https://cdn.test/${uploads.length}.${meta.extension ?? 'png'}`;
  });
  return uploads;
};

const artifactsOf = (chatClient) => chatClient.saved.flatMap((m) => m.artifacts ?? []);

test('PDF agent with the user own Anthropic model: the provider builds the file, Omnexa delivers it', async () => {
  const seen = recorder();
  const uploads = captureUploads();
  const calls = network([
    [at(/\/v1\/messages$/), anthropicAnswer(['file_1'])],
    [at(/file_1\/content$/), PDF_BYTES],
  ]);
  const { app, chatClient } = buildApp({
    settingsFor: async () => settings({ pdf: { provider: 'anthropic', model: 'claude-pdf' } }),
  });

  const res = await streamTurn(app, { prompt: 'Write a pdf about tea', agent: 'pdf' });
  assert.ok(parseSSE(res.body).some((e) => e.event === 'done'));

  assert.deepEqual(uploads[0].buffer, PDF_BYTES, "the provider's own file is what is delivered");
  assert.equal(uploads[0].extension, 'pdf');
  const [artifact] = artifactsOf(chatClient);
  assert.equal(artifact.type, 'PDF');
  assert.equal(artifact.title, 'Tea Guide');
  assert.equal(artifact.format, 'pdf');
  assert.equal(artifact.url, 'https://cdn.test/1.pdf');
  assert.equal(artifact.source, undefined, 'no Omnexa outline behind a provider-made file');
  assert.ok(!seen.some((call) => call.role === 'pdf'), "Omnexa's own PDF writer never ran");
  assert.match(calls[0].body.messages[0].content, /User request\n\nWrite a pdf about tea/);
  assert.deepEqual(freeModelsBuilt(), []);
});

test('PowerPoint agent with the user own OpenAI model builds the deck in the provider sandbox', async () => {
  recorder();
  const uploads = captureUploads();
  network([
    [at(/\/v1\/responses$/), openaiAnswer({ filename: 'deck.pptx', file: 'cfile_d' })],
    [at(/cfile_d\/content$/), PPTX_BYTES],
  ]);
  const { app, chatClient } = buildApp({
    settingsFor: async () => settings({ ppt: { provider: 'openai', model: 'gpt-deck' } }),
  });

  const res = await streamTurn(app, { prompt: 'Make a deck about tea', agent: 'ppt' });
  assert.ok(parseSSE(res.body).some((e) => e.event === 'done'));
  assert.deepEqual(uploads[0].buffer, PPTX_BYTES);
  assert.equal(uploads[0].extension, 'pptx');
  assert.equal(artifactsOf(chatClient)[0].type, 'Presentation');
  assert.equal(artifactsOf(chatClient)[0].title, 'Q3 Review');
});

test('Image agent with the user own image model: the model draws it and the free image service is never used', async () => {
  recorder();
  const uploads = captureUploads();
  setImageGenerator(() => {
    throw new Error('the free image service must not be used');
  });
  network([[at(/images\/generations/), { data: [{ b64_json: PNG.toString('base64') }] }]]);
  const { app, chatClient } = buildApp({
    settingsFor: async () => settings({ image: { provider: 'openai', model: 'gpt-image-test' } }),
  });

  const res = await streamTurn(app, { prompt: 'Draw a red fox in snow', agent: 'image' });
  assert.ok(parseSSE(res.body).some((e) => e.event === 'done'));
  assert.deepEqual(uploads[0].buffer, PNG);
  assert.equal(uploads[0].resourceType, 'image');
  assert.deepEqual(chatClient.saved.at(-1).images, ['https://cdn.test/1.png']);
  assert.match(chatClient.saved.at(-1).content, /Here is your image: Draw a red fox in snow/);
});

test('a provider that cannot draw is refused with a clear message, not handed to a free image service', async () => {
  recorder();
  setImageGenerator(() => {
    throw new Error('the free image service must not be used');
  });
  const { app } = buildApp({
    settingsFor: async () => settings({ image: { provider: 'anthropic', model: 'claude-x' } }),
  });
  const res = await streamTurn(app, { prompt: 'Draw a fox', agent: 'image' });
  const failure = parseSSE(res.body).find((e) => e.event === 'error');
  assert.equal(failure.data.code, 'PROVIDER_CANNOT_CREATE');
  assert.equal(failure.data.status, 422);
});

test('a rejected key during file creation is explained, never a generic failure', async () => {
  recorder();
  captureUploads();
  network([[at(/\/v1\/messages$/), reject(401, `invalid x-api-key ${KEYS.anthropic}`)]]);
  const { app } = buildApp({
    settingsFor: async () => settings({ pdf: { provider: 'anthropic', model: 'claude-x' } }),
  });
  const res = await streamTurn(app, { prompt: 'Write a pdf', agent: 'pdf' });
  const failure = parseSSE(res.body).find((e) => e.event === 'error');
  assert.equal(failure.data.code, 'PROVIDER_KEY_INVALID');
  assert.match(failure.data.message, /Anthropic rejected your API key/);
  assert.ok(!res.body.includes(KEYS.anthropic));
});

test('a model that is not suitable gets a pointed message', async () => {
  recorder();
  captureUploads();
  network([[at(/images\/generations/), reject(400, "Invalid value: 'gpt-4o'")]]);
  const { app } = buildApp({
    settingsFor: async () => settings({ image: { provider: 'openai', model: 'gpt-4o' } }),
  });
  const res = await streamTurn(app, { prompt: 'Draw a fox', agent: 'image' });
  const failure = parseSSE(res.body).find((e) => e.event === 'error');
  assert.equal(failure.data.code, 'PROVIDER_REQUEST_REJECTED');
  assert.match(failure.data.message, /gpt-4o/);
});

test('Auto: planning on the Auto model, then each agent step on the model chosen for that agent', async () => {
  const seen = recorder({
    plan: [
      { agent: 'chat', task: 'say hello' },
      { agent: 'pdf', task: 'write a document about tea' },
    ],
  });
  const { app } = buildApp({
    settingsFor: async () =>
      settings({
        auto: { provider: 'anthropic', model: 'claude-lead' },
        chat: { provider: 'openai', model: 'gpt-chat' },
        pdf: { provider: 'google', model: 'gemini-pdf' }, // Google cannot build files: it writes, Omnexa typesets
      }),
  });

  const res = await streamTurn(app, {
    prompt: 'Say hello, then write a pdf about tea',
    agent: 'auto',
  });
  assert.ok(parseSSE(res.body).some((e) => e.event === 'done'));

  const modelsFor = (role) =>
    new Set(seen.filter((call) => call.role === role).map((call) => call.model));
  assert.deepEqual(modelsFor('chat'), new Set(['gpt-chat']), 'the chat step: the Chat model');
  assert.deepEqual(modelsFor('pdf'), new Set(['gemini-pdf']), 'the PDF step: the PDF model');
  assert.deepEqual(modelsFor('title'), new Set(['claude-lead']), 'the title: the Auto model');
  // `router` is used by the planner (Auto model) and by the PDF step silent research (PDF model).
  assert.deepEqual(modelsFor('router'), new Set(['claude-lead', 'gemini-pdf']));
  assert.ok(
    seen.every((call) => call.apiKey === KEYS[call.provider]),
    "each call used its own provider's key",
  );
  assert.deepEqual(freeModelsBuilt(), []);
});

test('Auto: an agent left on Default inherits the Auto model for its whole step', async () => {
  const seen = recorder({
    plan: [
      { agent: 'chat', task: 'say hello' },
      { agent: 'pdf', task: 'write a document about tea' },
    ],
  });
  const { app } = buildApp({
    settingsFor: async () =>
      settings({
        auto: { provider: 'anthropic', model: 'claude-lead' },
        chat: { provider: 'openai', model: 'gpt-chat' },
      }),
  });
  await streamTurn(app, { prompt: 'Say hello, then write a pdf about tea', agent: 'auto' });
  assert.deepEqual(
    new Set(seen.filter((c) => c.role === 'chat').map((c) => c.model)),
    new Set(['gpt-chat']),
  );
  assert.deepEqual(
    new Set(seen.filter((c) => c.role === 'pdf').map((c) => c.model)),
    new Set(['claude-lead']),
  );
});

test('Auto: a file agent with its own capable model makes the file itself, while planning stays on the Auto model', async () => {
  const seen = recorder();
  const uploads = captureUploads();
  network([
    [at(/\/v1\/messages$/), anthropicAnswer(['file_z'])],
    [at(/file_z\/content$/), PDF_BYTES],
  ]);
  const { app, chatClient } = buildApp({
    settingsFor: async () =>
      settings({
        auto: { provider: 'openai', model: 'gpt-lead' },
        pdf: { provider: 'anthropic', model: 'claude-pdf' },
      }),
  });

  const res = await streamTurn(app, { prompt: 'Write a pdf about tea', agent: 'auto' });
  assert.ok(parseSSE(res.body).some((e) => e.event === 'done'));
  assert.deepEqual(uploads[0].buffer, PDF_BYTES);
  assert.equal(artifactsOf(chatClient)[0].title, 'Tea Guide');
  assert.ok(!seen.some((call) => call.role === 'pdf'), "Omnexa's PDF writer did not run");
  assert.deepEqual(
    new Set(seen.filter((c) => c.role === 'router').map((c) => c.model)),
    new Set(['claude-pdf']),
    'the PDF step research used the PDF model',
  );
});

test('Auto: an Image agent without its own model keeps the platform image service, with the Auto model writing the prompt', async () => {
  const seen = recorder();
  const uploads = captureUploads();
  setImageGenerator(async () => PNG);
  const { app } = buildApp({
    settingsFor: async () => settings({ auto: { provider: 'anthropic', model: 'claude-lead' } }),
  });

  await streamTurn(app, { prompt: 'Draw a picture of a red fox', agent: 'auto' });
  assert.deepEqual(
    new Set(seen.filter((c) => c.role === 'image').map((c) => c.model)),
    new Set(['claude-lead']),
  );
  assert.deepEqual(uploads[0].buffer, PNG);
});

test('Auto: a step that fails on the user account explains itself and keeps the earlier work', async () => {
  recorder({
    plan: [
      { agent: 'chat', task: 'say hello' },
      { agent: 'pdf', task: 'write a document about tea' },
    ],
  });
  captureUploads();
  network([[at(/\/v1\/responses$/), reject(429, 'Rate limit reached for requests')]]);
  const { app, chatClient } = buildApp({
    settingsFor: async () =>
      settings({
        auto: { provider: 'anthropic', model: 'claude-lead' },
        pdf: { provider: 'openai', model: 'gpt-pdf' },
      }),
  });

  const res = await streamTurn(app, {
    prompt: 'Say hello, then write a pdf about tea',
    agent: 'auto',
  });
  const answer = chatClient.saved.at(-1).content;
  assert.match(answer, /from-claude-lead/, 'the finished chat step is kept');
  assert.match(answer, /OpenAI is rate limiting your API key/);
  assert.ok(!parseSSE(res.body).some((e) => e.event === 'error'));
});

test('the keys never appear in the stream or in saved messages during native file creation', async () => {
  recorder();
  captureUploads();
  network([
    [at(/\/v1\/messages$/), anthropicAnswer(['file_s'])],
    [at(/file_s\/content$/), PDF_BYTES],
  ]);
  const { app, chatClient } = buildApp({
    settingsFor: async () => settings({ pdf: { provider: 'anthropic', model: 'claude-pdf' } }),
  });
  const res = await streamTurn(app, { prompt: 'Write a pdf', agent: 'pdf' });
  for (const key of Object.values(KEYS)) {
    assert.ok(!res.body.includes(key));
    assert.ok(!JSON.stringify(chatClient.saved).includes(key));
  }
});

// ---------------------------------------------------------------------------
// Fit with the rest of the platform: routing, token metering, verbatim documents
// ---------------------------------------------------------------------------

test('the Auto planner runs on the Auto model: the router must be handed the turn config', async () => {
  const seen = recorder({
    plan: [
      { agent: 'chat', task: 'say hello' },
      { agent: 'pdf', task: 'write a document about tea' },
    ],
  });
  const plan = selectUserLlm(
    settings({ auto: { provider: 'anthropic', model: 'claude-lead' } }),
    'auto',
  );

  const { plan: steps, via } = await decideRoute({
    prompt: 'Say hello, then write a pdf about tea',
    agent: 'auto',
    config: { configurable: { llm: plan } },
  });
  assert.equal(via, 'planner', 'the planner really ran, instead of the rules fallback');
  assert.deepEqual(
    steps.map((step) => step.agent),
    ['chat', 'pdf'],
  );
  assert.deepEqual(
    seen.map((call) => [call.role, call.model]),
    [['router', 'claude-lead']],
  );
});

test('without a turn (the developer page) the free planner is used, as before', async () => {
  const planner = createFakeModel({
    reply: () =>
      PLANNER([
        { agent: 'chat', task: 'a' },
        { agent: 'pdf', task: 'b' },
      ]),
  });
  overrideModel('router', planner);
  const { via } = await decideRoute({
    prompt: 'Say hello, then write a pdf about tea',
    agent: 'auto',
  });
  assert.equal(via, 'planner');
  assert.equal(planner.calls.length, 1);
});

const usageAnswer = (extra = {}) => ({
  ...anthropicAnswer(['file_u']),
  usage: { input_tokens: 1200, output_tokens: 3400 },
  ...extra,
});

test('tokens spent by a provider building a file reach your usage meter', async () => {
  network([
    [at(/\/v1\/messages$/), usageAnswer()],
    [at(/file_u\/content$/), PDF_BYTES],
  ]);
  const collector = createCollector();
  await runWithUsage(collector, () =>
    generateNativeDocument({ choice: choice('anthropic', 'claude-x'), kind: 'pdf', prompt: 'p' }),
  );
  assert.equal(collector.input, 1200);
  assert.equal(collector.output, 3400);
  assert.equal(collector.calls, 1);
  assert.deepEqual(collector.models['claude-x'], { input: 1200, output: 3400, calls: 1 });
});

test('every provider reports its token use in its own shape, and all of them are counted', async () => {
  const collector = createCollector();
  await runWithUsage(collector, async () => {
    network([
      [
        at(/images\/generations/),
        {
          data: [{ b64_json: PNG.toString('base64') }],
          usage: { input_tokens: 10, output_tokens: 20 },
        },
      ],
    ]);
    await generateNativeImage({ choice: choice('openai', 'img-a'), prompt: 'x' });

    network([
      [
        at(/:generateContent$/),
        {
          candidates: [{ content: { parts: [{ inlineData: { data: PNG.toString('base64') } }] } }],
          usageMetadata: { promptTokenCount: 30, candidatesTokenCount: 40 },
        },
      ],
    ]);
    await generateNativeImage({ choice: choice('google', 'gemini-img'), prompt: 'x' });

    network([
      [
        at(/chat\/completions$/),
        {
          choices: [
            {
              message: {
                images: [{ image_url: { url: `data:image/png;base64,${PNG.toString('base64')}` } }],
              },
            },
          ],
          usage: { prompt_tokens: 50, completion_tokens: 60 },
        },
      ],
    ]);
    await generateNativeImage({ choice: choice('openrouter', 'm/img'), prompt: 'x' });

    network([
      [
        at(/\/v1\/responses$/),
        { ...openaiAnswer(), usage: { input_tokens: 70, output_tokens: 80 } },
      ],
      [at(/content$/), PDF_BYTES],
    ]);
    await generateNativeDocument({ choice: choice('openai', 'gpt-doc'), kind: 'pdf', prompt: 'x' });
  });
  assert.equal(collector.input, 10 + 30 + 50 + 70);
  assert.equal(collector.output, 20 + 40 + 60 + 80);
  assert.equal(collector.calls, 4);
  assert.deepEqual(Object.keys(collector.models).sort(), [
    'gemini-img',
    'gpt-doc',
    'img-a',
    'm/img',
  ]);
});

test('a provider that reports no usage adds nothing, and a call outside any turn is harmless', async () => {
  network([[at(/images\/generations/), { data: [{ b64_json: PNG.toString('base64') }] }]]);
  const collector = createCollector();
  await runWithUsage(collector, () =>
    generateNativeImage({ choice: choice('openai', 'img'), prompt: 'x' }),
  );
  assert.equal(collector.input + collector.output, 0);

  network([
    [
      at(/images\/generations/),
      {
        data: [{ b64_json: PNG.toString('base64') }],
        usage: { input_tokens: 5, output_tokens: 5 },
      },
    ],
  ]);
  await generateNativeImage({ choice: choice('openai', 'img'), prompt: 'x' }); // no collector in scope: must not throw
});

test('a whole turn records the provider-built file on the per-user usage store', async () => {
  recorder();
  captureUploads();
  network([
    [at(/\/v1\/messages$/), usageAnswer()],
    [at(/file_u\/content$/), PDF_BYTES],
  ]);
  const recorded = [];
  const turns = createTurnService({
    graph,
    logger: silent,
    chatClient: createFakeChatClient({ stored: [] }),
    authClient: {
      getPreferences: async () => ({}),
      getLlmSettings: async () => settings({ pdf: { provider: 'anthropic', model: 'claude-pdf' } }),
    },
    usage: {
      check: async () => ({ limited: false }),
      record: async (userId, data) => recorded.push({ userId, ...data }),
    },
  });
  const app = createApp({ config: { NODE_ENV: 'test' }, logger: silent, turns });
  await streamTurn(app, { prompt: 'Write a pdf about tea', agent: 'pdf' });

  const turnRecord = recorded.find((entry) => entry.turn);
  assert.equal(turnRecord.userId, 'u1');
  assert.equal(turnRecord.agent, 'pdf');
  assert.equal(turnRecord.input, 1200);
  assert.equal(turnRecord.output, 3400);
});

test('a verbatim PDF stays verbatim: the provider never rewrites text the user wants preserved', async () => {
  recorder();
  const uploads = captureUploads();
  setNativeFetch(async () => {
    throw new Error('the provider must not be called for a verbatim document');
  });
  const chatClient = createFakeChatClient({
    stored: [
      { _id: '1', role: 'user', content: 'Write me some notes' },
      { _id: '2', role: 'assistant', content: '# My Notes\n\nExactly this text, nothing else.' },
    ],
  });
  const { app } = buildApp({
    chatClient,
    settingsFor: async () => settings({ pdf: { provider: 'anthropic', model: 'claude-pdf' } }),
  });

  const res = await streamTurn(app, { prompt: 'Make this a pdf word for word', agent: 'pdf' });
  assert.ok(parseSSE(res.body).some((e) => e.event === 'done'));
  assert.match(chatClient.saved.at(-1).content, /original text preserved/);
  assert.equal(artifactsOf(chatClient)[0].title, 'My Notes');
  assert.ok(
    uploads[0].buffer.subarray(0, 5).toString('latin1') === '%PDF-',
    "Omnexa's own typesetter made it",
  );
  assert.ok(!uploads[0].buffer.equals(PDF_BYTES));
});
