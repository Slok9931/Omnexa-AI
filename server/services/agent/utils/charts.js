/**
 * Chart specs shared by the PDF and PPT generators.
 *
 * The model describes a chart in JSON; `parseChart` turns that into a strict,
 * safe shape or explains why it cannot. Charts are an extra: callers drop a
 * rejected chart and still deliver the document.
 *
 *   { type: 'bar' | 'line' | 'pie' | 'doughnut',
 *     title, labels: string[], series: [{ name, values: number[] }], unit, caption }
 */
export const CHART_TYPES = ['bar', 'line', 'pie', 'doughnut'];

/** Distinct, print-friendly colours; indigo first to match the brand. */
export const CHART_COLORS = [
  '#4F46E5',
  '#0891B2',
  '#D97706',
  '#059669',
  '#DB2777',
  '#7C3AED',
  '#64748B',
  '#CA8A04',
];

const LIMITS = {
  labels: 12,
  pieLabels: 8,
  series: 4,
  labelChars: 24,
  titleChars: 80,
  nameChars: 30,
  unitChars: 12,
  captionChars: 160,
};

const TYPE_ALIASES = {
  column: 'bar',
  columns: 'bar',
  bars: 'bar',
  histogram: 'bar',
  trend: 'line',
  lines: 'line',
  area: 'line',
  donut: 'doughnut',
  ring: 'doughnut',
};

const clip = (value, max) => {
  const text = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};

/** Numbers pass; strings like "1,200", "45%" or "$3.5" are coerced; everything else is NaN. */
export const toNumber = (value) => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : Number.NaN;
  if (typeof value !== 'string') return Number.NaN;
  const cleaned = value.replace(/[,\s%$€£]/g, '');
  return /^-?\d*\.?\d+(e[+-]?\d+)?$/i.test(cleaned) ? Number(cleaned) : Number.NaN;
};

const readSeries = (raw) => {
  const source = raw.series ?? raw.datasets ?? raw.data;
  if (
    Array.isArray(source) &&
    source.length &&
    typeof source[0] === 'object' &&
    !Array.isArray(source[0])
  ) {
    return source.map((entry, index) => ({
      name: clip(entry.name ?? entry.label ?? `Series ${index + 1}`, LIMITS.nameChars),
      values: (entry.values ?? entry.data ?? []).map(toNumber),
    }));
  }
  // Flat form: { labels, values: [...] }
  const flat = raw.values ?? (Array.isArray(source) ? source : undefined);
  return Array.isArray(flat)
    ? [
        {
          name: clip(raw.seriesName ?? raw.title ?? 'Value', LIMITS.nameChars),
          values: flat.map(toNumber),
        },
      ]
    : [];
};

/** @returns {{ chart: object } | { error: string }} */
export const parseChart = (raw) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'not an object' };

  const requested = String(raw.type ?? 'bar')
    .toLowerCase()
    .trim();
  const type = CHART_TYPES.includes(requested) ? requested : (TYPE_ALIASES[requested] ?? 'bar');
  const isPie = type === 'pie' || type === 'doughnut';

  const rawLabels = raw.labels ?? raw.categories ?? raw.x;
  if (!Array.isArray(rawLabels) || rawLabels.length < 2)
    return { error: 'needs at least two labels' };
  if (rawLabels.length > (isPie ? LIMITS.pieLabels : LIMITS.labels)) {
    return { error: `too many labels (max ${isPie ? LIMITS.pieLabels : LIMITS.labels})` };
  }

  let series = readSeries(raw);
  if (!series.length) return { error: 'no data series' };
  if (isPie) series = series.slice(0, 1); // a pie shows one series
  if (series.length > LIMITS.series) return { error: `too many series (max ${LIMITS.series})` };

  const length = Math.min(rawLabels.length, ...series.map((entry) => entry.values.length));
  if (length < 2) return { error: 'labels and values do not line up' };
  if (
    series.some((entry) => entry.values.slice(0, length).some((value) => !Number.isFinite(value)))
  ) {
    return { error: 'values must be numbers' };
  }

  series = series.map((entry) => ({ name: entry.name, values: entry.values.slice(0, length) }));
  if (isPie) {
    const values = series[0].values;
    if (values.some((value) => value < 0))
      return { error: 'a pie chart cannot have negative values' };
    if (values.reduce((sum, value) => sum + value, 0) <= 0)
      return { error: 'a pie chart needs a positive total' };
  }

  return {
    chart: {
      type,
      title: clip(raw.title, LIMITS.titleChars),
      labels: rawLabels.slice(0, length).map((label) => clip(label, LIMITS.labelChars)),
      series,
      unit: clip(raw.unit, LIMITS.unitChars),
      caption: clip(raw.caption ?? raw.source, LIMITS.captionChars),
    },
  };
};

/** The chart, or null if the model's spec is unusable. */
export const normalizeChart = (raw) => parseChart(raw).chart ?? null;

/**
 * Round axis bounds and a step that gives about `ticks` gridlines.
 * Bars must start at zero to be honest, so callers pass `includeZero`.
 */
export const niceScale = (min, max, { ticks = 5, includeZero = false } = {}) => {
  let low = includeZero ? Math.min(min, 0) : min;
  let high = includeZero ? Math.max(max, 0) : max;
  if (low === high) {
    const pad = Math.abs(low) || 1;
    low -= pad / 2;
    high += pad / 2;
    if (includeZero) low = Math.min(low, 0);
  }
  const rough = (high - low) / Math.max(ticks - 1, 1);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const residual = rough / magnitude;
  // 2.5 matters: it turns 0..97 into 0/25/50/75/100 instead of a sparse 0/50/100.
  const step = ([1, 2, 2.5, 5, 10].find((nice) => residual <= nice) ?? 10) * magnitude;

  const round = (value) => Number(value.toPrecision(12)); // tame float noise like 0.30000000000000004
  const niceMin = round(Math.floor(low / step) * step);
  const niceMax = round(Math.ceil(high / step) * step);
  const values = [];
  for (let value = niceMin; value <= niceMax + step / 1e6; value += step) values.push(round(value));
  return { min: niceMin, max: niceMax, step: round(step), ticks: values };
};

const CURRENCY_PREFIX = new Set(['$', '€', '£']);

/** 1234567 -> "1.2M", 0.5 -> "0.5", with the unit attached ("45%", "-$3.5K", "12 runs"). */
export const formatValue = (value, unit = '') => {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  let text;
  if (abs >= 1e9) text = `${trim(abs / 1e9)}B`;
  else if (abs >= 1e6) text = `${trim(abs / 1e6)}M`;
  else if (abs >= 1e4) text = `${trim(abs / 1e3)}K`;
  else text = trim(abs);

  if (!unit) return `${sign}${text}`;
  if (unit === '%') return `${sign}${text}%`;
  if (CURRENCY_PREFIX.has(unit)) return `${sign}${unit}${text}`;
  return `${sign}${text} ${unit}`;
};

const trim = (value) => String(Number(value.toFixed(Math.abs(value) < 1 ? 3 : 1)));
