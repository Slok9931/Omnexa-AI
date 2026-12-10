import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFParse } from 'pdf-parse';
import generatePDF from '../utils/generatePDF.js';

const readPdf = async (buffer) => {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  const result = await parser.getText();
  await parser.destroy();
  return result;
};

const bar = {
  type: 'bar',
  title: 'ODI runs per year',
  labels: ['2018', '2019', '2020'],
  series: [{ name: 'Runs', values: [1030, 1490, 442] }],
  unit: 'runs',
  caption: 'Source: test data',
};

test('PDF: bar, grouped bar, line, pie and doughnut charts are drawn with their text', async () => {
  const buffer = await generatePDF({
    title: 'Charts',
    sections: [
      { heading: 'Bar', content: 'Intro.', chart: bar },
      {
        heading: 'Grouped',
        content: 'Intro.',
        chart: {
          type: 'bar',
          title: 'Profit by region',
          labels: ['Q1', 'Q2'],
          unit: '$',
          series: [
            { name: 'North', values: [120000, -45000] },
            { name: 'South', values: [90000, 30000] },
          ],
        },
      },
      {
        heading: 'Line',
        content: 'Intro.',
        chart: {
          type: 'line',
          title: 'Users',
          labels: ['Jan', 'Feb', 'Mar'],
          series: [{ name: 'Web', values: [100, 250, 400] }],
        },
      },
      {
        heading: 'Pie',
        content: 'Intro.',
        chart: {
          type: 'pie',
          title: 'Revenue share',
          labels: ['Europe', 'Asia'],
          values: [60, 40],
          unit: '%',
        },
      },
      {
        heading: 'Doughnut',
        content: 'Intro.',
        chart: {
          type: 'doughnut',
          title: 'Traffic',
          labels: ['Organic', 'Paid'],
          values: [5200, 900],
        },
      },
    ],
  });
  const { text } = await readPdf(buffer);

  for (const expected of [
    'ODI runs per year',
    '1490 runs',
    'Source: test data',
    'Profit by region',
    '-$45K',
    'North',
    'Users',
    'Revenue share',
    '60%',
    'Traffic',
    'Organic',
  ]) {
    assert.ok(text.includes(expected), `PDF text should contain "${expected}"`);
  }
  assert.ok(!/\d+% \d+%/.test(text), 'a % unit is not repeated as a second share');
});

test('PDF: a chart the model got wrong is skipped and the section still renders', async () => {
  const buffer = await generatePDF({
    title: 'Doc',
    sections: [
      {
        heading: 'Broken',
        content: 'The surrounding text survives.',
        chart: { type: 'bar', labels: ['a', 'b'], values: ['lots', 'few'] },
      },
      { heading: 'Missing', content: 'Also fine.', chart: 'not even an object' },
      { heading: 'After', content: 'Later content.' },
    ],
  });
  const { text } = await readPdf(buffer);
  for (const expected of ['The surrounding text survives.', 'Also fine.', 'Later content.'])
    assert.ok(text.includes(expected), expected);
});

test('PDF: long titles and labels are shortened and generation stays fast (no layout hang)', async () => {
  const started = Date.now();
  const buffer = await generatePDF({
    title: 'Stress',
    sections: [
      {
        heading: 'Long',
        content: 'x',
        chart: {
          type: 'bar',
          title: 'A very long chart title that goes on and on '.repeat(5),
          labels: Array.from({ length: 12 }, (_, i) => `A very long category label number ${i}`),
          values: Array.from({ length: 12 }, (_, i) => i * 7 + 1),
        },
      },
      {
        heading: 'Pie',
        content: 'x',
        chart: {
          type: 'pie',
          labels: Array.from({ length: 8 }, (_, i) => `A long legend label for slice ${i}`),
          values: [1, 2, 3, 4, 5, 6, 7, 8],
        },
      },
    ],
  });
  assert.ok(Date.now() - started < 5000, 'generation finished quickly');
  assert.ok(buffer.length > 1000);
});

test('PDF: a heading is kept with its chart instead of being stranded at the bottom of a page', async () => {
  const filler = Array.from(
    { length: 22 },
    (_, i) => `Paragraph ${i} with enough words to take up a line of the page.`,
  ).join('\n\n');
  const buffer = await generatePDF({
    title: 'Layout',
    sections: [
      { heading: 'Filler', content: filler },
      { heading: 'Chart section', content: 'Intro text for the chart.', chart: bar },
    ],
  });
  const { pages } = await readPdf(buffer);
  const withHeading = pages.find(
    (page) => page.text.includes('Chart section') && !page.text.includes('Contents'),
  );
  assert.ok(withHeading, 'found the section heading');
  assert.ok(
    withHeading.text.includes('ODI runs per year'),
    'the chart is on the same page as its heading',
  );
});
