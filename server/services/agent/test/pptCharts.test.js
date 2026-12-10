import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { generatePPT } from '../utils/generatePPT.js';

const build = async (slides) => {
  const ppt = await generatePPT({ title: 'Deck', slides });
  const zip = await JSZip.loadAsync(Buffer.from(await ppt.write({ outputType: 'nodebuffer' })));
  const read = (pattern) =>
    Promise.all(
      Object.keys(zip.files)
        .filter((name) => pattern.test(name))
        .sort()
        .map(async (name) => ({ name, xml: await zip.file(name).async('string') })),
    );
  return {
    charts: await read(/^ppt\/charts\/chart\d+\.xml$/),
    slides: await read(/^ppt\/slides\/slide\d+\.xml$/),
  };
};

const bar = {
  type: 'bar',
  title: 'ODI runs per year',
  labels: ['2019', '2020'],
  series: [{ name: 'Runs', values: [1490, 442] }],
  unit: 'runs',
};

test('each chart type becomes a native PowerPoint chart with the right data', async () => {
  const { charts } = await build([
    { title: 'Bar', points: ['a'], chart: bar },
    {
      title: 'Line',
      chart: {
        type: 'line',
        labels: ['Jan', 'Feb'],
        series: [
          { name: 'Web', values: [10, 25] },
          { name: 'App', values: [5, 9] },
        ],
      },
    },
    { title: 'Pie', chart: { type: 'pie', labels: ['A', 'B'], values: [60, 40], unit: '%' } },
    { title: 'Doughnut', chart: { type: 'doughnut', labels: ['X', 'Y'], values: [3, 7] } },
  ]);
  assert.equal(charts.length, 4);
  const kinds = ['c:barChart', 'c:lineChart', 'c:pieChart', 'c:doughnutChart'];
  kinds.forEach((kind, index) =>
    assert.ok(charts[index].xml.includes(`<${kind}`), `chart ${index + 1} is a ${kind}`),
  );

  assert.match(charts[0].xml, /ODI runs per year/);
  assert.match(charts[0].xml, /<c:v>1490<\/c:v>/);
  assert.match(charts[0].xml, /<c:v>2019<\/c:v>/);
  assert.match(charts[1].xml, /<c:v>Web<\/c:v>[\s\S]*<c:v>App<\/c:v>/, 'both series are present');
});

test('chart slides keep their key points, and the chart slide is a real graphic frame', async () => {
  const { slides } = await build([
    { title: 'Runs', points: ['Peak in 2019', 'Dip in 2020'], chart: bar },
  ]);
  const chartSlide = slides.find((slide) => slide.xml.includes('Runs'));
  assert.ok(
    chartSlide.xml.includes('<p:graphicFrame'),
    'the chart is a graphic frame, not an image',
  );
  assert.ok(!chartSlide.xml.includes('<p:pic'), 'no raster image is involved');
  assert.match(chartSlide.xml, /Peak in 2019/);
  assert.match(chartSlide.xml, /Dip in 2020/);
});

test('a chart the model got wrong is ignored without losing the slide', async () => {
  const { charts, slides } = await build([
    {
      title: 'Broken',
      points: ['Text survives'],
      chart: { type: 'bar', labels: ['a', 'b'], values: ['lots', 'few'] },
    },
    { title: 'Garbage', points: ['Also fine'], chart: 'bar chart please' },
  ]);
  assert.equal(charts.length, 0);
  const text = slides.map((slide) => slide.xml).join('');
  assert.match(text, /Text survives/);
  assert.match(text, /Also fine/);
});

test('extra points continue on a following slide without repeating the chart', async () => {
  const { charts, slides } = await build([
    { title: 'Many', points: ['p1', 'p2', 'p3', 'p4', 'p5'], chart: bar },
  ]);
  assert.equal(charts.length, 1, 'the chart appears once');
  const text = slides.map((slide) => slide.xml).join('');
  assert.match(text, /Many \(continued\)/);
  assert.match(text, /p5/);
});

test('slides without charts are unchanged: same layout, no chart parts', async () => {
  const { charts, slides } = await build([{ title: 'Plain', points: ['one', 'two', 'three'] }]);
  assert.equal(charts.length, 0);
  assert.ok(slides.some((slide) => slide.xml.includes('Plain')));
});
