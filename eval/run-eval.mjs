#!/usr/bin/env node
/**
 * Runs the PDF Q&A eval against a live Omnexa deployment.
 *
 *   OMNEXA_SESSION_COOKIE=<sessionId cookie> node eval/run-eval.mjs
 *
 * It creates a conversation, uploads eval/sample-document.pdf to it, asks every
 * question in eval/questions.json through the same `/agent/chat` endpoint the
 * browser uses (agent "rag"), scores the answers, and prints accuracy plus the
 * questions that failed. A copy of the run is written to eval/results/.
 *
 * Credentials (either one, both read from the environment):
 *   OMNEXA_SESSION_COOKIE   the `sessionId` cookie value, with or without "sessionId="
 *   OMNEXA_FIREBASE_TOKEN   a Firebase ID token, exchanged at /auth/login for a session
 * With neither, the script prints why it skipped and exits 0, so CI stays green.
 *
 * Optional:
 *   OMNEXA_BASE_URL           API base, default https://omnexa-ai-iota.vercel.app/api
 *   OMNEXA_EVAL_DELAY_MS      pause between questions, default 4000
 *   OMNEXA_EVAL_RETRIES       retries per question on a failed request, default 2
 *   OMNEXA_EVAL_MIN_ACCURACY  fail the run (exit 1) below this accuracy, e.g. 0.8
 *
 * A run is resumable. Each answered question is written to the state file as it
 * lands, so a deployment that throttles or times out can be measured over
 * several passes:
 *
 *   OMNEXA_EVAL_STATE=/tmp/omnexa-eval.json node eval/run-eval.mjs   # pass 1
 *   OMNEXA_EVAL_STATE=/tmp/omnexa-eval.json node eval/run-eval.mjs   # pass 2, resumes
 *
 * The state file keeps the conversation id, so resumed questions still run in
 * the same conversation and see the same document and history.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scoreQuestion, summarize } from './score.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = (process.env.OMNEXA_BASE_URL || 'https://omnexa-ai-iota.vercel.app/api').replace(
  /\/+$/,
  '',
);
const SESSION_COOKIE = process.env.OMNEXA_SESSION_COOKIE?.trim();
const FIREBASE_TOKEN = process.env.OMNEXA_FIREBASE_TOKEN?.trim();
const DELAY_MS = Number(process.env.OMNEXA_EVAL_DELAY_MS ?? 4000);
const RETRIES = Number(process.env.OMNEXA_EVAL_RETRIES ?? 2);
const STATE_FILE = process.env.OMNEXA_EVAL_STATE || null;
const MIN_ACCURACY = process.env.OMNEXA_EVAL_MIN_ACCURACY
  ? Number(process.env.OMNEXA_EVAL_MIN_ACCURACY)
  : null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pct = (value) => `${(value * 100).toFixed(1)}%`;

/** Exchanges a Firebase ID token for the session cookie, the same way the client does. */
const login = async (token) => {
  const response = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  if (!response.ok) throw new Error(`login failed: ${response.status} ${await response.text()}`);
  const cookies = response.headers.getSetCookie?.() ?? [];
  const session = cookies.find((cookie) => cookie.startsWith('sessionId='));
  if (!session) throw new Error('login succeeded but returned no sessionId cookie');
  return session.split(';')[0];
};

const cookieHeader = async () => {
  if (SESSION_COOKIE) {
    return SESSION_COOKIE.includes('=') ? SESSION_COOKIE : `sessionId=${SESSION_COOKIE}`;
  }
  return login(FIREBASE_TOKEN);
};

/** One API call. `body` is JSON, `form` is multipart. */
const call = async (cookie, path, { method = 'GET', body, form } = {}) => {
  const headers = { cookie, accept: 'application/json' };
  if (body) headers['content-type'] = 'application/json';
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 500) };
  }
  if (!response.ok) {
    const detail = data?.message || data?.raw || response.statusText;
    throw new Error(`${method} ${path} -> ${response.status}: ${detail}`);
  }
  return data;
};

const uploadSample = async (cookie, conversationId, documentPath) => {
  const bytes = await readFile(documentPath);
  const form = new FormData();
  form.append('conversationId', conversationId);
  form.append('file', new Blob([bytes], { type: 'application/pdf' }), 'sample-document.pdf');
  const { document } = await call(cookie, '/agent/documents', { method: 'POST', form });
  return document;
};

/** Scores a stored record, or reports why the request never produced an answer. */
const score = ({ question, record }) => {
  if (!record || record.error) {
    return {
      id: question.id,
      kind: question.kind,
      question: question.question,
      passed: false,
      requestError: true,
      pageHit: null,
      missing: [],
      reason: `request failed: ${record?.error ?? 'not asked'}`,
    };
  }
  return {
    ...scoreQuestion({ question, answer: record.answer, sources: record.sources }),
    requestError: false,
    answer: record.answer,
    sources: record.sources,
    ms: record.ms,
  };
};

/** Asks one question, retrying the request itself (not the scoring) on failure. */
const ask = async (cookie, conversationId, question) => {
  let lastError = null;
  for (let attempt = 0; attempt <= RETRIES; attempt += 1) {
    try {
      const reply = await call(cookie, '/agent/chat', {
        method: 'POST',
        body: { conversationId, prompt: question.question, agent: 'rag' },
      });
      return { answer: reply.answer ?? '', sources: reply.sources ?? [], error: null };
    } catch (error) {
      lastError = error.message;
      if (attempt === RETRIES) break;
      // A rate-limited gateway says how long to wait; otherwise back off a little.
      const retryAfter = Number(/try again in (\d+)\s*second/i.exec(lastError)?.[1] ?? 0);
      await sleep(retryAfter > 0 ? Math.min(retryAfter * 1000 + 1000, 65_000) : 8000 * (attempt + 1));
    }
  }
  return { answer: '', sources: [], error: lastError };
};

const loadState = async (file) => {
  if (!file) return null;
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
};

const main = async () => {
  if (!SESSION_COOKIE && !FIREBASE_TOKEN) {
    console.log(
      'PDF Q&A eval skipped: no OMNEXA_SESSION_COOKIE or OMNEXA_FIREBASE_TOKEN in the environment.\n' +
        'Set one to run it against a deployment (see eval/README.md).',
    );
    return 0;
  }

  const questions = JSON.parse(await readFile(join(HERE, 'questions.json'), 'utf8'));
  const cookie = await cookieHeader();
  const me = await call(cookie, '/me');

  const state = await loadState(STATE_FILE);
  let conversationId = state?.conversationId;
  let document = state?.document;
  if (!conversationId) {
    const conversation = await call(cookie, '/chat/create-conversation');
    conversationId = conversation._id;
    document = await uploadSample(cookie, conversationId, join(HERE, questions.document));
  }
  // A question that failed at the HTTP level is not answered, so a later pass retries it.
  const done = new Map(
    (state?.results ?? [])
      .filter((result) => !result.error)
      .map((result) => [result.id, result]),
  );
  const resumed = done.size ? ` (resuming, ${done.size} already answered)` : '';
  console.log(`signed in as ${me.email ?? me._id} on ${BASE}${resumed}`);
  console.log(
    `document ${document.filename}: ${document.pages} page(s), ${document.chunks} chunk(s) ` +
      `in conversation ${conversationId}`,
  );

  const save = async () => {
    if (!STATE_FILE) return;
    await writeFile(
      STATE_FILE,
      `${JSON.stringify({ baseUrl: BASE, account: me.email ?? null, conversationId, document, results: [...done.values()] }, null, 2)}\n`,
    );
  };

  for (const question of questions.questions) {
    if (done.has(question.id)) continue;
    const started = Date.now();
    const { answer, sources, error } = await ask(cookie, conversationId, question);
    // The raw answer is what gets stored, so a scorer fix re-scores old runs
    // instead of asking the app the same question again.
    done.set(question.id, { id: question.id, answer, sources, error, ms: Date.now() - started });
    await save();
    const scored = score({ question, record: done.get(question.id) });
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    const detail = scored.passed ? '' : `  <- ${scored.reason}`;
    console.log(
      `${scored.passed ? 'PASS' : 'FAIL'} ${scored.id} (${seconds}s) ${answer
        .replace(/\s+/g, ' ')
        .slice(0, 80)}${detail}`,
    );
    await sleep(DELAY_MS);
  }

  const results = questions.questions.map((question) => score({ question, record: done.get(question.id) }));
  const totals = summarize(results);
  console.log(
    `\naccuracy ${totals.passed}/${totals.total} (${pct(totals.accuracy)}) · ` +
      `answerable ${totals.answerable.passed}/${totals.answerable.total} · ` +
      `refusals ${totals.notFound.passed}/${totals.notFound.total} · ` +
      `answered-only ${pct(totals.answeredAccuracy)} · ` +
      `request errors ${totals.requestErrors} · ` +
      `right page retrieved ${totals.pageHit.hits}/${totals.pageHit.total} (${pct(totals.pageHit.rate)})`,
  );
  if (totals.failures.length) {
    console.log('\nfailures');
    for (const failure of totals.failures) console.log(`  ${failure.id}: ${failure.reason}`);
  }

  const run = {
    runAt: new Date().toISOString(),
    baseUrl: BASE,
    account: me.email ?? null,
    conversationId,
    document: { filename: document.filename, pages: document.pages, chunks: document.chunks },
    totals,
    results,
  };
  const resultsDir = join(HERE, 'results');
  await mkdir(resultsDir, { recursive: true });
  const file = join(resultsDir, `run-${run.runAt.replace(/[:.]/g, '-')}.json`);
  await writeFile(file, `${JSON.stringify(run, null, 2)}\n`);
  console.log(`\nwrote ${file}`);

  if (MIN_ACCURACY !== null && totals.accuracy < MIN_ACCURACY) {
    console.error(
      `accuracy ${pct(totals.accuracy)} is below OMNEXA_EVAL_MIN_ACCURACY ${pct(MIN_ACCURACY)}`,
    );
    return 1;
  }
  return 0;
};

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(`eval failed: ${error.message}`);
    process.exit(1);
  },
);
