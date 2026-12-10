import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { PDFParse } from 'pdf-parse';
import { clearModelOverrides, overrideModel } from '../config/llmModels.js';
import { setUploadHandler } from '../config/cloudinary.js';
import { setSearchTool } from '../config/tavily.js';
import { buildApp, createFakeModel, parseSSE, streamTurn } from './helpers.js';

const CHART = {
  type: 'bar',
  title: 'ODI runs per year',
  labels: ['2019', '2020', '2021'],
  series: [{ name: 'Runs', values: [1490, 442, 906] }],
  unit: 'runs',
  caption: 'Source: test',
};
const PDF_JSON = JSON.stringify({
  title: 'Report',
  sections: [
    { heading: 'Runs', content: 'Runs scored per year.', chart: CHART },
    {
      heading: 'Bad chart',
      content: 'Text stays.',
      chart: { type: 'bar', labels: ['a', 'b'], values: ['x', 'y'] },
    },
  ],
});
const PPT_JSON = JSON.stringify({
  title: 'Deck',
  slides: [{ title: 'Runs', points: ['Peak in 2019'], chart: CHART }],
});

const model = () =>
  createFakeModel({
    reply: (text) => {
      if (text.includes("Omnexa AI's PDF agent")) return PDF_JSON;
      if (text.includes("Omnexa AI's presentation agent")) return PPT_JSON;
      return '{"search": false}';
    },
  });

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
  setUploadHandler(null);
});

const run = async (body, fake = model()) => {
  overrideModel('*', fake);
  const { app } = buildApp();
  const events = parseSSE((await streamTurn(app, body)).body);
  return { events, fake };
};

test('PDF agent: the model is taught the chart format and honesty rule, and the chart reaches the file', async () => {
  const { events, fake } = await run({
    prompt: 'Create a PDF report of runs per year',
    agent: 'pdf',
    attachments: [{ name: 'd.csv', content: 'year,runs' }],
  });
  assert.ok(events.some((e) => e.event === 'done'));

  const prompt = fake.calls.find(
    (call) => typeof call === 'string' && call.includes("Omnexa AI's PDF agent"),
  );
  assert.match(prompt, /# Charts \(optional\)/);
  assert.match(prompt, /Never invent, estimate or "illustrate" figures/);
  assert.match(prompt, /"type": "bar"/);

  const parser = new PDFParse({ data: new Uint8Array(uploaded[0].buffer) });
  const { text } = await parser.getText();
  await parser.destroy();
  for (const expected of ['ODI runs per year', '1490 runs', 'Source: test', 'Text stays.'])
    assert.ok(text.includes(expected), expected);
});

test('PPT agent: the chart becomes a native chart in the deck', async () => {
  const { events, fake } = await run({
    prompt: 'Make a deck of runs per year',
    agent: 'ppt',
    attachments: [{ name: 'd.csv', content: 'year,runs' }],
  });
  assert.ok(events.some((e) => e.event === 'done'));

  const prompt = fake.calls.find(
    (call) => typeof call === 'string' && call.includes("Omnexa AI's presentation agent"),
  );
  assert.match(prompt, /takeaways, not data dumps/);

  const zip = await JSZip.loadAsync(uploaded[0].buffer);
  const chartFiles = Object.keys(zip.files).filter((name) =>
    /^ppt\/charts\/chart\d+\.xml$/.test(name),
  );
  assert.equal(chartFiles.length, 1);
  assert.match(await zip.file(chartFiles[0]).async('string'), /<c:v>1490<\/c:v>/);
});

test('research and charts work together: sources are appended after the chart section', async () => {
  setSearchTool({
    invoke: async () => ({
      results: [
        {
          title: 'Stats page',
          url: 'https://stats.example.com/x',
          content: 'Runs: 1490, 442, 906',
        },
      ],
    }),
  });
  const fake = createFakeModel({
    reply: (text) => {
      if (text.includes('You decide whether a web search'))
        return '{"search": true, "query": "rohit sharma runs per year"}';
      if (text.includes("Omnexa AI's PDF agent")) return PDF_JSON;
      return 'chat';
    },
  });
  const { events } = await run(
    { prompt: 'Create a PDF with a chart of Rohit Sharma runs per year', agent: 'pdf' },
    fake,
  );
  assert.ok(events.some((e) => e.event === 'sources'));

  const parser = new PDFParse({ data: new Uint8Array(uploaded[0].buffer) });
  const { text } = await parser.getText();
  await parser.destroy();
  assert.ok(text.includes('ODI runs per year'));
  assert.ok(
    text.indexOf('Sources') > text.indexOf('ODI runs per year'),
    'Sources comes after the chart',
  );
  assert.match(text, /stats\.example\.com/);
});
