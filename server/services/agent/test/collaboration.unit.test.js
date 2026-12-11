import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { clearModelOverrides, overrideModel } from '../config/llmModels.js';
import { buildMemory, clearMemoryCache, KEEP_RECENT, SUMMARIZE_ABOVE } from '../utils/memory.js';
import { historyAsText, selectHistory } from '../utils/prompt.js';
import {
  collectWork,
  describeArtifact,
  extractMermaid,
  messageText,
  workBlock,
} from '../utils/work.js';
import {
  buildInventory,
  detectImageType,
  ensureRequestedVisuals,
  imageSize,
  resolveVisuals,
  setImageFetcher,
  setMermaidRenderer,
  visualsGuide,
} from '../utils/visuals.js';
import { detectAgents, needsPlanner } from '../utils/routing.js';
import { normalizePlan, parsePlan, planFromHits } from '../graph/plan.js';
import { createFakeModel, PNG } from './helpers.js';

const PROJECT = {
  id: 1,
  type: 'Project',
  title: 'Small calculator',
  files: [{ name: 'script.js', content: 'function add(a, b) { return a + b; }' }],
};
const DIAGRAM = '```mermaid\nflowchart TD\n  A[Start] --> B[Add]\n```\nThe flow of the calculator.';

const history = [
  { _id: '1', role: 'user', content: 'Give me a small calculator' },
  {
    _id: '2',
    role: 'assistant',
    content: 'Code generated successfully.',
    artifacts: [PROJECT],
    agent: 'coding',
  },
  { _id: '3', role: 'user', content: 'Now give me the flow diagram of this calculator logic' },
  { _id: '4', role: 'assistant', content: DIAGRAM, agent: 'diagram' },
];

beforeEach(() => {
  clearModelOverrides();
  clearMemoryCache();
  setMermaidRenderer(null);
  setImageFetcher(null);
});
after(() => {
  clearModelOverrides();
  setMermaidRenderer(null);
  setImageFetcher(null);
});

test('a message that produced a project is described, so later turns know the code exists', () => {
  assert.match(
    describeArtifact(PROJECT),
    /Generated project "Small calculator" with files: script\.js/,
  );
  const text = messageText(history[1]);
  assert.match(text, /Code generated successfully\./);
  assert.match(text, /script\.js/);
  assert.equal(messageText(history[0]), 'Give me a small calculator', 'user text is untouched');
});

test('collectWork finds code, diagrams and the request each answered, newest first', () => {
  const work = collectWork({ messages: history });
  assert.equal(work.projects[0].files[0].name, 'script.js');
  assert.equal(work.diagrams.length, 1);
  assert.match(work.diagrams[0].request, /flow diagram/);
  assert.deepEqual(extractMermaid(DIAGRAM), ['flowchart TD\n  A[Start] --> B[Add]']);
});

test('collectWork includes steps already finished in this turn', () => {
  const work = collectWork({
    messages: [],
    stepResults: [{ agent: 'diagram', task: 'draw it', text: DIAGRAM, images: [], artifacts: [] }],
  });
  assert.equal(work.diagrams.length, 1);
});

test('web search thumbnails are not mistaken for generated images', () => {
  const work = collectWork({
    messages: [
      { role: 'assistant', content: 'x', agent: 'search', images: ['https://news.example/a.jpg'] },
      {
        role: 'assistant',
        content: 'y',
        agent: 'image',
        images: ['https://res.cloudinary.com/x/1.jpg'],
      },
    ],
  });
  assert.deepEqual(
    work.images.map((image) => image.url),
    ['https://res.cloudinary.com/x/1.jpg'],
  );
});

test('workBlock shows the code itself and is empty when there is no earlier work', () => {
  assert.equal(workBlock(collectWork({ messages: [] })), '');
  const block = workBlock(collectWork({ messages: history }));
  assert.match(block, /function add\(a, b\)/);
  assert.match(block, /flowchart TD/);
});

test('short conversations pass through; long ones keep a pinned summary of older turns', async () => {
  const short = await buildMemory({ messages: history, conversationId: 'c1' });
  assert.equal(short.length, 4);
  assert.ok(!short.some((message) => message.pinned));

  const long = Array.from({ length: SUMMARIZE_ABOVE + 6 }, (_, index) => ({
    _id: String(index),
    role: index % 2 ? 'assistant' : 'user',
    content: `message ${index}`,
  }));
  const model = createFakeModel({ reply: () => '- The user is building a calculator' });
  overrideModel('*', model);
  const memory = await buildMemory({ messages: long, conversationId: 'c2' });
  assert.equal(memory.length, KEEP_RECENT + 2);
  assert.ok(memory[0].pinned && /building a calculator/.test(memory[0].content));
  assert.equal(
    memory.at(-1).content,
    long.at(-1).content,
    'recent messages are kept word for word',
  );

  await buildMemory({ messages: long, conversationId: 'c2' });
  assert.equal(model.calls.length, 1, 'an unchanged history is not summarised twice');
});

test("if the summariser fails, the user's earlier requests are still remembered", async () => {
  overrideModel('*', {
    invoke: async () => {
      throw new Error('down');
    },
  });
  const long = Array.from({ length: SUMMARIZE_ABOVE + 4 }, (_, index) => ({
    _id: String(index),
    role: index % 2 ? 'assistant' : 'user',
    content: `request number ${index}`,
  }));
  const memory = await buildMemory({ messages: long, conversationId: 'c3' });
  assert.match(memory[0].content, /The user asked: request number 0/);
});

test('the pinned summary is never trimmed away', () => {
  const messages = [
    { role: 'user', pinned: true, content: 'SUMMARY' },
    { role: 'assistant', pinned: true, content: 'ok' },
    ...Array.from({ length: 30 }, (_, i) => ({ role: 'user', content: `m${i}` })),
  ];
  const picked = selectHistory(messages, { maxMessages: 3 });
  assert.equal(picked[0].content, 'SUMMARY');
  assert.equal(picked.length, 5);
  assert.match(historyAsText(messages, 2), /^user: SUMMARY/);
});

test('image helpers recognise PNG and JPEG and read their size', () => {
  assert.equal(detectImageType(PNG), 'png');
  assert.deepEqual(imageSize(PNG), { width: 1, height: 1 });
  assert.equal(detectImageType(Buffer.from('<svg></svg> not an image')), null);
  const jpeg = Buffer.from(
    'ffd8ffe000104a46494600010100000100010000ffc0000b08000a00140100110000',
    'hex',
  );
  assert.equal(detectImageType(jpeg), 'jpeg');
  assert.deepEqual(imageSize(jpeg), { width: 20, height: 10 });
});

test('the picture guide is only shown when it can help', () => {
  assert.equal(
    visualsGuide({ inventory: [], prompt: 'write a report on tides', target: 'section' }),
    '',
  );
  const inventory = buildInventory(collectWork({ messages: history }));
  const guide = visualsGuide({ inventory, prompt: 'make a pdf', target: 'section' });
  assert.match(guide, /diagram-1: Mermaid flowchart/);
});

test('resolveVisuals draws diagrams, falls back to source, and ignores invented ids', async () => {
  const inventory = buildInventory(collectWork({ messages: history }));
  setMermaidRenderer(async () => PNG);
  const sections = [
    {
      visuals: [
        { id: 'diagram-1', caption: 'Flow' },
        { id: 'diagram-99', caption: 'bogus' },
      ],
    },
    { visuals: [{ id: 'diagram-1', caption: 'Again' }] },
  ];
  assert.equal(await resolveVisuals({ containers: sections, inventory }), 2);
  assert.ok(Buffer.isBuffer(sections[0].images[0].buffer));
  assert.equal(sections[0].images.length, 1, 'the invented id is dropped');
  assert.equal(sections[1].images[0].caption, 'Again');
  assert.equal(sections[0].visuals, undefined);

  setMermaidRenderer(async () => {
    throw new Error('renderer offline');
  });
  const broken = [{ visuals: [{ id: 'diagram-1', caption: 'Flow' }] }];
  await resolveVisuals({ containers: broken, inventory });
  assert.match(broken[0].images[0].code, /flowchart TD/, 'the diagram source is kept');

  setMermaidRenderer(async () => Buffer.from('<html>error page</html>'));
  const notImage = [{ visuals: [{ id: 'diagram-1' }] }];
  await resolveVisuals({ containers: notImage, inventory });
  assert.ok(notImage[0].images[0].code, 'a non-image response is treated as a failure');
});

test('resolveVisuals limits new illustrations and survives bad sections', async () => {
  const containers = [
    'just a string',
    null,
    { visuals: [1, 2, 3].map((n) => ({ generate: `a lighthouse at dusk number ${n}` })) },
  ];
  const { setImageGenerator } = await import('../utils/imageGen.js');
  const prompts = [];
  setImageGenerator(async (prompt) => (prompts.push(prompt), PNG));
  try {
    await resolveVisuals({ containers, inventory: [] });
  } finally {
    setImageGenerator(null);
  }
  assert.equal(containers[2].images.length, 2, 'two new images at most');
  assert.equal(prompts.length, 2);
});

test('an explicit request for the diagram is honoured even if the model forgot it', () => {
  const inventory = buildInventory(collectWork({ messages: history }));
  const sections = [{ heading: 'Overview' }];
  ensureRequestedVisuals({
    containers: sections,
    inventory,
    prompt: 'generate a PDF explaining the code with the image',
    title: 'T',
    addContainer: (visuals, heading) => sections.push({ heading, visuals }),
  });
  assert.equal(sections.length, 2);
  assert.equal(sections[1].visuals[0].id, 'diagram-1');

  const untouched = [{ heading: 'Overview' }];
  ensureRequestedVisuals({
    containers: untouched,
    inventory,
    prompt: 'generate a PDF explaining the code',
    title: 'T',
    addContainer: () => assert.fail('no picture was asked for'),
  });
});

test('the router detects several deliverables and chained requests', () => {
  assert.deepEqual(detectAgents('Draw a flowchart and then create a PDF of it'), [
    'diagram',
    'pdf',
  ]);
  assert.equal(needsPlanner('Create a PDF about Rohit Sharma'), false);
  assert.equal(needsPlanner('Create a PDF and also a slide deck'), true);
  assert.equal(needsPlanner('Build a calculator and then write a PDF about it'), true);
});

test('plans are cleaned: known agents, no repeats, document builders last, at most four', () => {
  const options = { prompt: 'original', hasDocuments: false };
  const plan = normalizePlan(
    [
      { agent: 'pdf', task: 'package it' },
      { agent: 'coding', task: 'build it' },
      { agent: 'pdf', task: 'again' },
      { agent: 'wizard', task: '?' },
      { agent: 'rag', task: 'no documents here' },
      { agent: 'diagram' },
    ],
    options,
  );
  assert.deepEqual(
    plan.map((step) => step.agent),
    ['coding', 'diagram', 'pdf'],
  );
  assert.equal(plan[1].task, 'original', 'a missing task falls back to the user request');
  assert.deepEqual(parsePlan('chat', options), [{ agent: 'chat', task: 'original' }]);
  assert.deepEqual(parsePlan('I would say banana', options), []);
  assert.deepEqual(
    planFromHits(['pdf', 'diagram'], 'x').map((step) => step.agent),
    ['diagram', 'pdf'],
  );
});
