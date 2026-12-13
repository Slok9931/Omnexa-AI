import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { createDocumentService } from '../services/document.service.js';
import { silent } from './helpers.js';

const documents = createDocumentService({
  store: null,
  chatClient: null,
  limits: { maxMb: 15, maxPages: 300, maxDocuments: 5 },
});

const buildApp = (GOOGLE_API_KEY = 'google-key') =>
  createApp({
    config: { INTERNAL_API_KEY: 'internal-key', GOOGLE_API_KEY, NODE_ENV: 'test' },
    logger: silent,
    turns: { run: async () => {} },
    documents,
  });

const dictation = (app) =>
  request(app).post('/transcribe').set('x-internal-key', 'internal-key').set('x-user-id', 'user-1');

const attachAudio = (req, mimeType = 'audio/webm') =>
  req.attach('audio', Buffer.from('opus-bytes'), {
    filename: 'dictation.webm',
    contentType: mimeType,
  });

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

const stubGemini = (handler) => {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return handler(url, init);
  };
  return calls;
};

const reply = (text) => async () => ({
  ok: true,
  status: 200,
  json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }),
});

describe('dictation transcription', () => {
  it('sends the clip to Gemini and returns the transcript', async () => {
    const calls = stubGemini(reply(' build a pomodoro timer '));
    const res = await attachAudio(dictation(buildApp()));

    assert.equal(res.status, 200);
    assert.equal(res.body.text, 'build a pomodoro timer');
    assert.match(calls[0].url, /models\/gemini-4-hydrogen:generateContent/);
    const [, audioPart] = calls[0].body.contents[0].parts;
    assert.equal(audioPart.inline_data.mime_type, 'audio/webm');
    assert.equal(Buffer.from(audioPart.inline_data.data, 'base64').toString(), 'opus-bytes');
  });

  it('drops the codec from the container before asking Gemini', async () => {
    const calls = stubGemini(reply('hi'));
    await attachAudio(dictation(buildApp()), 'audio/webm;codecs=opus');

    assert.equal(calls[0].body.contents[0].parts[1].inline_data.mime_type, 'audio/webm');
  });

  it('rejects a request with no recording', async () => {
    const res = await dictation(buildApp());

    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'AUDIO_REQUIRED');
  });

  it('rejects audio it cannot send to the provider', async () => {
    const res = await attachAudio(dictation(buildApp()), 'text/plain');

    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'AUDIO_TYPE_UNSUPPORTED');
  });

  it('says so when the server has no key configured', async () => {
    const res = await attachAudio(dictation(buildApp(null)));

    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'TRANSCRIBE_DISABLED');
  });

  it('turns a provider failure into a 502 without leaking its message', async () => {
    stubGemini(async () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: { message: 'API key not valid' } }),
    }));
    const res = await attachAudio(dictation(buildApp()));

    assert.equal(res.status, 502);
    assert.equal(res.body.code, 'TRANSCRIBE_UPSTREAM');
    assert.doesNotMatch(res.body.message, /API key not valid/);
  });

  it('needs the internal key and a user identity like every other agent route', async () => {
    const res = await request(buildApp())
      .post('/transcribe')
      .set('x-internal-key', 'internal-key')
      .attach('audio', Buffer.from('x'), { filename: 'a.webm', contentType: 'audio/webm' });

    assert.equal(res.status, 401);
  });
});
