import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { PDFParse } from 'pdf-parse';
import { clearModelOverrides, overrideModel } from '../config/llmModels.js';
import { setUploadHandler } from '../config/cloudinary.js';
import { setSearchTool } from '../config/tavily.js';
import { buildApp, createFakeModel, parseSSE, streamTurn } from './helpers.js';

const PLANNER = 'You decide whether a web search';
const FACTS =
  'Rohit Sharma scored 264 runs against Sri Lanka in 2014, the highest individual ODI score.';

const searchResult = {
  results: [
    {
      title: 'Rohit Sharma - Wikipedia',
      url: 'https://en.wikipedia.org/wiki/Rohit_Sharma',
      content: FACTS,
    },
  ],
};

const fakeSearch = () => {
  const queries = [];
  setSearchTool({ invoke: async ({ query }) => (queries.push(query), searchResult) });
  return queries;
};

const PDF_JSON = JSON.stringify({
  title: 'Rohit Sharma',
  sections: [{ heading: 'Career', content: 'He holds the record ODI score of 264.' }],
});
const PPT_JSON = JSON.stringify({
  title: 'Rohit Sharma',
  slides: [{ title: 'Career', points: ['Record 264 in ODIs'] }],
});

/** Model that plays planner, router, PDF agent and PPT agent depending on the prompt. */
const scriptedModel = ({
  plan = { search: true, query: 'Rohit Sharma career records' },
  plannerThrows = false,
} = {}) =>
  createFakeModel({
    words: ['A diagram.'],
    reply: (text) => {
      if (text.includes(PLANNER)) {
        if (plannerThrows) throw new Error('planner down');
        return typeof plan === 'string' ? plan : JSON.stringify(plan);
      }
      if (text.includes("Omnexa AI's PDF agent")) return PDF_JSON;
      if (text.includes("Omnexa AI's presentation agent")) return PPT_JSON;
      return 'chat';
    },
  });

const plannerCalls = (model) =>
  model.calls.filter((call) => typeof call === 'string' && call.includes(PLANNER));
let uploaded;

beforeEach(() => {
  clearModelOverrides();
  setSearchTool(null);
  uploaded = [];
  setUploadHandler(
    (buffer, options) => (
      uploaded.push({ buffer, ...options }),
      `https://files.test/${uploaded.length}.${options.extension}`
    ),
  );
});
after(() => {
  clearModelOverrides();
  setSearchTool(null);
  setUploadHandler(null);
});

const run = async (body, { preferences, model = scriptedModel() } = {}) => {
  overrideModel('*', model);
  const { app, chatClient } = buildApp({ preferences });
  const events = parseSSE((await streamTurn(app, body)).body);
  return { events, model, chatClient };
};

test('PDF: plans a search, researches, writes the PDF with the facts, and lists the sources in it', async () => {
  const queries = fakeSearch();
  const { events, model, chatClient } = await run({
    prompt: 'Create a PDF about Rohit Sharma',
    agent: 'auto',
  });

  assert.equal(events[0].data.agent, 'pdf', 'the rules routed it to the PDF agent');
  const statuses = events.filter((e) => e.event === 'status').map((e) => e.data.message);
  assert.deepEqual(statuses, [
    'Researching: Rohit Sharma career records…',
    'Writing your document…',
    'Typesetting the PDF…',
  ]);
  assert.deepEqual(
    queries,
    ['Rohit Sharma career records'],
    'the planner wrote the query, not the raw request',
  );

  assert.equal(
    events.find((e) => e.event === 'sources').data.sources[0].url,
    'https://en.wikipedia.org/wiki/Rohit_Sharma',
  );
  const pdfPrompt = model.calls.find(
    (call) => typeof call === 'string' && call.includes("Omnexa AI's PDF agent"),
  );
  assert.match(pdfPrompt, /# Background research/);
  assert.match(pdfPrompt, /scored 264 runs/);

  // The real generated PDF: read the text back out of it.
  assert.equal(uploaded.length, 1);
  const parser = new PDFParse({ data: new Uint8Array(uploaded[0].buffer) });
  const { text } = await parser.getText();
  await parser.destroy();
  assert.match(text, /Career/);
  assert.match(text, /Sources/, 'the PDF ends with a Sources section');
  assert.match(text, /en\.wikipedia\.org\/wiki\/Rohit_Sharma/);

  const reply = chatClient.saved.find((m) => m.role === 'assistant');
  assert.equal(reply.sources.length, 1, 'the chat message shows the same sources');
  assert.equal(reply.artifacts[0].format, 'pdf');
});

test('PPT: researches first and ends the deck with a Sources slide', async () => {
  fakeSearch();
  const { events } = await run({ prompt: 'Make a presentation about Rohit Sharma', agent: 'auto' });
  assert.equal(events[0].data.agent, 'ppt');
  assert.ok(events.some((e) => e.event === 'sources'));

  const zip = await JSZip.loadAsync(uploaded[0].buffer);
  const slideXml = await Promise.all(
    Object.keys(zip.files)
      .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .map((n) => zip.file(n).async('string')),
  );
  const sourcesSlide = slideXml.find((xml) => xml.includes('>Sources<'));
  assert.ok(sourcesSlide, 'a slide titled Sources exists');
  assert.match(sourcesSlide, /Rohit Sharma - Wikipedia/);
});

test('diagram: the research notes reach the system prompt and the sources are emitted', async () => {
  fakeSearch();
  const { events, model } = await run({
    prompt: 'architecture diagram of the Netflix recommendation system',
    agent: 'diagram',
  });
  assert.deepEqual(events.map((e) => e.event).slice(0, 4), ['meta', 'status', 'sources', 'status']);
  const system = model.calls.find(Array.isArray)[0].content;
  assert.match(system, /# Background research/);
  assert.match(system, /scored 264 runs/);
});

test('a planner that says no means no search and an unchanged prompt', async () => {
  const queries = fakeSearch();
  const model = scriptedModel({ plan: { search: false } });
  const { events } = await run(
    { prompt: 'Create a PDF with a weekly meal plan', agent: 'pdf' },
    { model },
  );
  assert.equal(queries.length, 0);
  assert.equal(
    events.some((e) => e.event === 'sources'),
    false,
  );
  assert.doesNotMatch(
    model.calls.find((c) => typeof c === 'string' && c.includes("Omnexa AI's PDF agent")),
    /# Background research/,
  );
  const parser = new PDFParse({ data: new Uint8Array(uploaded[0].buffer) });
  assert.doesNotMatch((await parser.getText()).text, /Sources/);
  await parser.destroy();
});

test('the user can switch research off in Settings: the planner is never consulted', async () => {
  const queries = fakeSearch();
  const model = scriptedModel();
  await run(
    { prompt: 'Create a PDF about Rohit Sharma', agent: 'pdf' },
    { model, preferences: { webContext: false } },
  );
  assert.equal(plannerCalls(model).length, 0);
  assert.equal(queries.length, 0);
  assert.equal(uploaded.length, 1, 'the PDF is still produced');
});

test('attached files are the source material, so no research runs', async () => {
  const queries = fakeSearch();
  const model = scriptedModel();
  await run(
    {
      prompt: 'Create a PDF from this',
      agent: 'pdf',
      attachments: [{ name: 'notes.txt', content: 'my private notes about Rohit Sharma' }],
    },
    { model },
  );
  assert.equal(plannerCalls(model).length, 0);
  assert.equal(queries.length, 0, 'private file contents are never sent to a search engine');
});

test('agents that must not research do not: chat and rag', async () => {
  const queries = fakeSearch();
  const model = scriptedModel();
  await run({ prompt: 'Who is Rohit Sharma?', agent: 'chat' }, { model });
  await run({ prompt: 'Summarize this', agent: 'rag' }, { model });
  assert.equal(plannerCalls(model).length, 0);
  assert.equal(queries.length, 0);
});

test('research failures never block the task', async () => {
  // 1. the search provider throws
  setSearchTool({
    invoke: async () => {
      throw new Error('tavily down');
    },
  });
  const failed = await run({ prompt: 'Create a PDF about Rohit Sharma', agent: 'pdf' });
  assert.ok(failed.events.some((e) => e.event === 'status' && /unavailable/.test(e.data.message)));
  assert.ok(
    failed.events.some((e) => e.event === 'done'),
    'the PDF was still delivered',
  );

  // 2. search returns nothing
  setSearchTool({ invoke: async () => ({ results: [] }) });
  const empty = await run({ prompt: 'Create a PDF about Rohit Sharma', agent: 'pdf' });
  assert.ok(empty.events.some((e) => e.event === 'done'));
  assert.equal(
    empty.events.some((e) => e.event === 'sources'),
    false,
  );

  // 3. the planner model fails, or answers with junk
  fakeSearch();
  for (const model of [
    scriptedModel({ plannerThrows: true }),
    scriptedModel({ plan: 'I think you should search!' }),
  ]) {
    const result = await run(
      { prompt: 'Create a PDF about Rohit Sharma', agent: 'pdf' },
      { model },
    );
    assert.ok(result.events.some((e) => e.event === 'done'));
    assert.equal(
      result.events.some((e) => e.event === 'sources'),
      false,
    );
  }
});
