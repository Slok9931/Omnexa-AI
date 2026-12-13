import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { PDFParse } from 'pdf-parse';
import { clearModelOverrides, overrideModel } from '../config/llmModels.js';
import { setUploadHandler } from '../config/cloudinary.js';
import { setSearchTool } from '../config/tavily.js';
import { setMermaidRenderer } from '../utils/visuals.js';
import { clearMemoryCache } from '../utils/memory.js';
import {
  buildApp,
  createFakeChatClient,
  createFakeModel,
  parseSSE,
  PNG,
  streamTurn,
} from './helpers.js';

const CODE = 'function add(a, b) { return a + b; }';
const PROJECT_JSON = JSON.stringify({ files: [{ name: 'script.js', content: CODE }] });
const MERMAID =
  '```mermaid\nflowchart TD\n  A[Start] --> B[Add numbers]\n```\nThe calculator flow.';
const PDF_WITH_VISUAL = JSON.stringify({
  title: 'Calculator Code Explanation',
  sections: [
    {
      heading: 'How it works',
      content: 'The add function sums two numbers.',
      visuals: [{ id: 'diagram-1', caption: 'Calculator flow' }],
    },
  ],
});
const PDF_WITHOUT_VISUAL = JSON.stringify({
  title: 'Calculator Code Explanation',
  sections: [{ heading: 'How it works', content: 'The add function sums two numbers.' }],
});

const PROJECT = {
  id: 1,
  type: 'Project',
  title: 'calculator',
  files: [{ name: 'script.js', content: CODE }],
};
const calculatorHistory = [
  { _id: '1', role: 'user', content: 'Give me a small calculator' },
  {
    _id: '2',
    role: 'assistant',
    content: 'Code generated successfully.',
    artifacts: [PROJECT],
    agent: 'coding',
  },
  { _id: '3', role: 'user', content: 'Now give me the flow diagram of this calculator logic' },
  { _id: '4', role: 'assistant', content: MERMAID, agent: 'diagram' },
];

let uploaded;
beforeEach(() => {
  clearModelOverrides();
  clearMemoryCache();
  setSearchTool(null);
  setMermaidRenderer(async () => PNG);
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
  setMermaidRenderer(null);
  setUploadHandler(null);
});

/** One scripted model that plays every role, chosen by what the prompt says. */
const team = ({ pdf = PDF_WITH_VISUAL, plan } = {}) =>
  createFakeModel({
    words: [MERMAID],
    reply: (text) => {
      if (text.includes('You are the planner')) return plan ?? 'chat';
      if (text.includes('You decide whether a web search')) return '{"search": false}';
      if (text.includes('You are an intent classifier')) return 'PROJECT_GENERATION';
      if (text.includes("Omnexa AI's coding agent")) return PROJECT_JSON;
      if (text.includes("Omnexa AI's PDF agent")) return pdf;
      return 'chat';
    },
  });

const run = async (body, { model, stored = calculatorHistory } = {}) => {
  overrideModel('*', model);
  const { app, chatClient } = buildApp({ chatClient: createFakeChatClient({ stored }) });
  const events = parseSSE((await streamTurn(app, body)).body);
  return { events, model, saved: chatClient.saved };
};

const pdfPrompt = (model) =>
  model.calls.find((call) => typeof call === 'string' && call.includes("Omnexa AI's PDF agent"));
const hasImage = (buffer) => buffer.toString('latin1').includes('/Subtype /Image');

test('your conversation: "a PDF explaining the code with the image" now sees the code and embeds the diagram', async () => {
  const { events, model, saved } = await run(
    {
      prompt: 'Now generate a PDF explaining the code of the calculator with the image',
      agent: 'auto',
    },
    { model: team() },
  );

  assert.equal(events[0].data.agent, 'pdf');
  assert.ok(!events.some((e) => e.event === 'error'));
  const prompt = pdfPrompt(model);
  assert.ok(prompt.includes(CODE), 'the PDF agent can read the calculator code');
  assert.match(prompt, /diagram-1: Mermaid flowchart/, 'and knows the diagram is available');

  const pdf = uploaded.find((file) => file.extension === 'pdf');
  assert.ok(hasImage(pdf.buffer), 'the PDF contains the diagram as a real image');
  const artifact = saved.at(-1).artifacts[0];
  assert.match(artifact.source, /How it works/, 'the document text is kept for later edits');
});

test('the diagram is embedded even when the model forgets to reference it', async () => {
  await run(
    {
      prompt: 'Now generate a PDF explaining the code of the calculator with the image',
      agent: 'auto',
    },
    { model: team({ pdf: PDF_WITHOUT_VISUAL }) },
  );
  const pdf = uploaded.find((file) => file.extension === 'pdf');
  assert.ok(hasImage(pdf.buffer));
});

test('if the diagram cannot be drawn, its source is printed instead of dropping it', async () => {
  setMermaidRenderer(async () => {
    throw new Error('offline');
  });
  await run(
    {
      prompt: 'Now generate a PDF explaining the code of the calculator with the image',
      agent: 'auto',
    },
    { model: team() },
  );
  const pdf = uploaded.find((file) => file.extension === 'pdf');
  assert.ok(!hasImage(pdf.buffer));
  const parser = new PDFParse({ data: pdf.buffer });
  const { text } = await parser.getText();
  assert.match(text, /flowchart TD/);
});

test('the diagram agent now sees the code it is asked to draw', async () => {
  const model = team();
  await run({ prompt: 'Draw a flowchart of the calculator logic', agent: 'auto' }, { model });
  const messages = model.calls.find(Array.isArray);
  assert.ok(messages[0].content.includes(CODE), 'earlier code is part of the diagram agent prompt');
});

test('a follow-up on a project modifies it instead of starting from nothing', async () => {
  const model = team();
  await run({ prompt: 'add dark mode to the calculator', agent: 'coding' }, { model });
  const generation = model.calls.find(
    (c) => typeof c === 'string' && c.includes("Omnexa AI's coding agent"),
  );
  assert.match(generation, /# Existing project/);
  assert.ok(generation.includes(CODE));
});

test('a single function in any language is answered by the assistant, not the project builder', async () => {
  const model = createFakeModel({
    reply: (text) => (text.includes('You are an intent classifier') ? 'CODE_GENERATION' : 'chat'),
    words: ['```python\n', 'def multiply(a, b):\n    return a * b\n', '```\n', 'prints 42'],
  });
  const { events, model: used } = await run(
    {
      prompt:
        'Write a tiny Python function named multiply that returns the product of two integers, with one example call.',
      agent: 'coding',
    },
    { model, stored: [] },
  );

  const prompts = used.calls.filter((call) => typeof call === 'string');
  assert.ok(
    !prompts.some((call) => call.includes("Omnexa AI's coding agent")),
    'the front-end project builder is not used for a single function',
  );
  const streamed = used.calls.find(Array.isArray);
  assert.match(
    streamed?.[0]?.content ?? '',
    /Omnexa AI's coding assistant/,
    'the language-agnostic assistant answers instead',
  );
  const done = events.find((event) => event.event === 'done').data.message;
  assert.match(done.content, /def multiply/);
  assert.ok(!done.artifacts?.length, 'no project artifact is created');
});

test('long conversations keep their early facts through a summary', async () => {
  const stored = Array.from({ length: 30 }, (_, index) => ({
    _id: String(index + 1),
    role: index % 2 ? 'assistant' : 'user',
    content: index === 0 ? 'My project is called Orion' : `filler ${index}`,
  }));
  const model = createFakeModel({
    reply: (text) =>
      text.includes('maintain the memory') ? '- The user project is called Orion' : 'chat',
    words: ['ok'],
  });
  await run({ prompt: 'what is my project called?', agent: 'chat' }, { model, stored });
  const messages = model.calls.find(Array.isArray);
  assert.match(messages[1].content, /project is called Orion/);
  assert.equal(messages.length, 1 + 2 + 14 + 1, 'system + pinned pair + recent window + prompt');
});

/* ------------------------- teamwork ------------------------- */

const PLAN = JSON.stringify({
  steps: [
    { agent: 'coding', task: 'Build a small calculator' },
    { agent: 'diagram', task: 'Draw the flow of the calculator logic' },
    {
      agent: 'pdf',
      task: 'Write a PDF explaining the calculator code, including the flow diagram',
    },
  ],
});
const TEAM_PROMPT =
  'Build a small calculator, draw its flow and then write a PDF explaining the code';

test('several agents work together: coding, then diagram, then a PDF that uses both', async () => {
  const { events, model, saved } = await run(
    { prompt: TEAM_PROMPT, agent: 'auto' },
    { model: team({ plan: PLAN }), stored: [] },
  );

  const metas = events.filter((e) => e.event === 'meta');
  assert.deepEqual(metas[0].data, { agent: 'coding', agents: ['coding', 'diagram', 'pdf'] });
  assert.deepEqual(
    metas.map((m) => m.data.agent),
    ['coding', 'diagram', 'pdf'],
    'the badge follows the active agent',
  );
  const statuses = events.filter((e) => e.event === 'status').map((e) => e.data.message);
  assert.ok(statuses.includes('Step 1 of 3: Coding…'));
  assert.ok(statuses.includes('Step 2 of 3: Diagram…'));
  assert.ok(statuses.includes('Step 3 of 3: PDF…'));

  const done = events.find((e) => e.event === 'done').data.message;
  assert.match(done.content, /Built your project/);
  assert.match(done.content, /flowchart TD/);
  assert.match(done.content, /Your PDF "Calculator Code Explanation" is ready/);
  assert.deepEqual(
    done.artifacts.map((a) => a.type),
    ['Project', 'PDF'],
  );
  assert.equal(saved.at(-1).agent, 'pdf');

  // The PDF agent received the work of both earlier agents...
  const prompt = pdfPrompt(model);
  assert.match(prompt, /# Team work/);
  assert.ok(prompt.includes(CODE), 'the code written by the coding agent');
  assert.match(prompt, /diagram-1/, 'the diagram drawn by the diagram agent');
  // ...and its own task, not the whole request.
  assert.match(prompt, /Write a PDF explaining the calculator code, including the flow diagram/);

  const pdf = uploaded.find((file) => file.extension === 'pdf');
  assert.ok(hasImage(pdf.buffer), 'the diagram made in this same turn is inside the PDF');
});

test('if a later step fails, the earlier results are kept', async () => {
  const { events, saved } = await run(
    { prompt: TEAM_PROMPT, agent: 'auto' },
    { model: team({ plan: PLAN, pdf: '{"error":"cannot do that"}' }), stored: [] },
  );
  assert.ok(!events.some((e) => e.event === 'error'), 'the turn does not fail as a whole');
  const content = saved.at(-1).content;
  assert.match(content, /Built your project/);
  assert.match(content, /flowchart TD/);
  assert.match(content, /I could not finish the PDF step/, 'the failure is said in plain words');
  assert.doesNotMatch(content, /cannot do that/, 'the branch reason stays in the server log');
  assert.equal(saved.at(-1).artifacts.length, 1, 'the project is still delivered');
});

test('a search step feeds its sources to the document step', async () => {
  setSearchTool({
    invoke: async () => ({
      results: [
        { title: 'Tides', url: 'https://tides.example/a', content: 'Tides rise twice a day.' },
      ],
    }),
  });
  const plan = JSON.stringify({
    steps: [
      { agent: 'search', task: 'How often do tides rise?' },
      { agent: 'pdf', task: 'Write a PDF about tides' },
    ],
  });
  const model = team({ plan, pdf: PDF_WITHOUT_VISUAL });
  const { events } = await run(
    { prompt: 'Research tides and then write a PDF about them', agent: 'auto' },
    { model, stored: [] },
  );

  assert.equal(
    events.filter((e) => e.event === 'status').some((e) => /Researching/.test(e.data.message)),
    false,
    'no second search for the PDF',
  );
  assert.match(pdfPrompt(model), /Tides rise twice a day/, 'the PDF agent got the search notes');
  const pdf = uploaded.find((file) => file.extension === 'pdf');
  const parser = new PDFParse({ data: pdf.buffer });
  assert.match((await parser.getText()).text, /tides\.example/, 'and lists the source');
});

test('an explicit agent choice is never expanded into a team', async () => {
  const { events } = await run(
    { prompt: TEAM_PROMPT, agent: 'chat' },
    { model: team({ plan: PLAN }), stored: [] },
  );
  // The title frame can land before meta, so find meta rather than assuming it
  // leads the stream: what matters is the agent it names.
  const meta = events.find((e) => e.event === 'meta');
  assert.deepEqual(meta.data, { agent: 'chat' });
  assert.ok(!events.some((e) => e.event === 'status' && /Step \d/.test(e.data.message)));
});

test('a single obvious request still skips the planner entirely', async () => {
  const { model } = await run(
    { prompt: 'Create a PDF about tides', agent: 'auto' },
    { model: team({ pdf: PDF_WITHOUT_VISUAL }), stored: [] },
  );
  assert.ok(!model.calls.some((c) => typeof c === 'string' && c.includes('You are the planner')));
});
