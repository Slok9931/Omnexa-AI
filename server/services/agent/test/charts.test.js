import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatValue, niceScale, normalizeChart, parseChart, toNumber } from '../utils/charts.js';

test('toNumber coerces the formats models like to produce, and refuses the rest', () => {
  assert.equal(toNumber(12), 12);
  assert.equal(toNumber('1,200'), 1200);
  assert.equal(toNumber('45%'), 45);
  assert.equal(toNumber('$3.5'), 3.5);
  assert.equal(toNumber(' -7.25 '), -7.25);
  for (const bad of ['n/a', '', 'about 5', NaN, Infinity, null, undefined, {}, [], '1.2.3'])
    assert.ok(Number.isNaN(toNumber(bad)), String(bad));
});

test('a well-formed chart passes through, trimmed to safe lengths', () => {
  const chart = normalizeChart({
    type: 'bar',
    title: 'Runs per year',
    labels: ['2019', '2020', '2021'],
    unit: 'runs',
    series: [
      { name: 'Rohit', values: [1490, 442, 906] },
      { name: 'Kohli', values: [1377, 1000, 800] },
    ],
  });
  assert.equal(chart.type, 'bar');
  assert.deepEqual(chart.series[1], { name: 'Kohli', values: [1377, 1000, 800] });
  assert.equal(chart.unit, 'runs');
});

test('alternative shapes the model may use are understood', () => {
  const flat = normalizeChart({ type: 'column', labels: ['A', 'B'], values: ['1,000', '2,500'] });
  assert.equal(flat.type, 'bar');
  assert.deepEqual(flat.series[0].values, [1000, 2500]);

  const datasets = normalizeChart({
    type: 'Donut',
    categories: ['x', 'y'],
    datasets: [{ label: 'Share', data: [30, 70] }],
  });
  assert.equal(datasets.type, 'doughnut');
  assert.equal(datasets.series[0].name, 'Share');

  assert.equal(
    normalizeChart({ type: 'weird', labels: ['a', 'b'], values: [1, 2] }).type,
    'bar',
    'unknown types fall back to bar',
  );
  assert.equal(normalizeChart({ type: 'area', labels: ['a', 'b'], values: [1, 2] }).type, 'line');
});

test('unusable charts are rejected with a reason instead of being drawn wrongly', () => {
  const cases = [
    [null, /not an object/],
    [{ labels: ['a'], values: [1] }, /two labels/],
    [{ labels: ['a', 'b'] }, /no data series/],
    [{ labels: ['a', 'b'], values: [1, 'many'] }, /must be numbers/],
    [
      { labels: Array.from({ length: 13 }, (_, i) => `l${i}`), values: Array(13).fill(1) },
      /too many labels/,
    ],
    [
      {
        type: 'pie',
        labels: Array.from({ length: 9 }, (_, i) => `l${i}`),
        values: Array(9).fill(1),
      },
      /too many labels/,
    ],
    [
      {
        labels: ['a', 'b'],
        series: Array.from({ length: 5 }, () => ({ name: 's', values: [1, 2] })),
      },
      /too many series/,
    ],
    [{ type: 'pie', labels: ['a', 'b'], values: [5, -1] }, /negative/],
    [{ type: 'pie', labels: ['a', 'b'], values: [0, 0] }, /positive total/],
  ];
  for (const [raw, reason] of cases) {
    const result = parseChart(raw);
    assert.match(result.error ?? '', reason, JSON.stringify(raw)?.slice(0, 60));
    assert.equal(normalizeChart(raw), null);
  }
});

test('mismatched lengths are trimmed to what lines up; a pie keeps only its first series', () => {
  const chart = normalizeChart({ labels: ['a', 'b', 'c', 'd'], values: [1, 2, 3] });
  assert.deepEqual(chart.labels, ['a', 'b', 'c']);
  const pie = normalizeChart({
    type: 'pie',
    labels: ['a', 'b'],
    series: [
      { name: 'one', values: [1, 2] },
      { name: 'two', values: [3, 4] },
    ],
  });
  assert.equal(pie.series.length, 1);
  assert.equal(pie.series[0].name, 'one');
});

test('long text is shortened so it cannot break the layout', () => {
  const chart = normalizeChart({
    title: 'T'.repeat(300),
    labels: ['L'.repeat(100), 'b'],
    values: [1, 2],
    caption: 'c'.repeat(500),
  });
  assert.ok(chart.title.length <= 80);
  assert.ok(chart.labels[0].length <= 24);
  assert.ok(chart.caption.length <= 160);
  assert.ok(chart.labels[0].endsWith('…'));
});

test('niceScale gives round bounds, includes zero for bars, and survives edge cases', () => {
  assert.deepEqual(niceScale(0, 97), { min: 0, max: 100, step: 25, ticks: [0, 25, 50, 75, 100] });
  const bars = niceScale(1490, 1700, { includeZero: true });
  assert.equal(bars.min, 0);
  assert.ok(bars.max >= 1700);
  const line = niceScale(1490, 1700);
  assert.ok(line.min > 0 && line.min <= 1490, 'a line chart may zoom in on the data');
  assert.ok(niceScale(5, 5).ticks.length >= 2, 'a flat series still gets an axis');
  assert.deepEqual(niceScale(-40, 60).ticks.includes(0), true);
  assert.ok(niceScale(0.1, 0.4).ticks.every((t) => Number.isFinite(t)));
  const noisy = niceScale(0, 0.3);
  assert.ok(
    noisy.ticks.every((t) => String(t).length < 8),
    'no 0.30000000000000004 style noise',
  );
});

test('formatValue is compact and attaches units sensibly', () => {
  assert.equal(formatValue(950), '950');
  assert.equal(formatValue(12500), '12.5K');
  assert.equal(formatValue(2_300_000), '2.3M');
  assert.equal(formatValue(4_000_000_000), '4B');
  assert.equal(formatValue(0.456), '0.456');
  assert.equal(formatValue(45, '%'), '45%');
  assert.equal(formatValue(3500, '$'), '$3500');
  assert.equal(formatValue(12, 'runs'), '12 runs');
  assert.equal(formatValue(-1500000, '$'), '-$1.5M');
  assert.equal(formatValue(-45000, '$'), '-$45K');
  assert.equal(formatValue(-8, '%'), '-8%');
  assert.equal(formatValue(-0.5), '-0.5');
});
