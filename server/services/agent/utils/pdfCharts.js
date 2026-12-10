import { CHART_COLORS, formatValue, niceScale } from './charts.js';

const PAD = 12;
const TITLE_H = 20;
const LEGEND_H = 18;
const PLOT_H = 190;
const XLABEL_H = 22;
const CAPTION_H = 16;
const PIE_RADIUS = 78;
const GRID = '#e5e7eb';
const AXIS = '#9ca3af';

const isPie = (chart) => chart.type === 'pie' || chart.type === 'doughnut';
const colorOf = (index) => CHART_COLORS[index % CHART_COLORS.length];

/** Height of the whole chart card, so callers can reserve space (or move to the next page) first. */
export const chartHeight = (chart) => {
  const title = chart.title ? TITLE_H : 0;
  const caption = chart.caption ? CAPTION_H : 0;
  if (isPie(chart)) return PAD * 2 + title + PIE_RADIUS * 2 + 14 + caption;
  const legend = chart.series.length > 1 ? LEGEND_H : 0;
  return PAD * 2 + title + legend + 6 + PLOT_H + XLABEL_H + caption;
};

/**
 * Draws a bar, line, pie or doughnut chart at the current position as vector
 * graphics, so it stays sharp at any zoom and needs no image library.
 *
 * @param {{doc: object, fonts: object}} ctx
 * @param {object} chart   a spec from `normalizeChart`
 * @param {{left: number, width: number, ensure: Function, colors: object}} layout
 */
export const drawChart = (ctx, chart, layout) => {
  const { doc, fonts } = ctx;
  const { left, width, ensure, colors } = layout;
  const height = chartHeight(chart);
  ensure(ctx, height);

  const top = doc.y;
  const innerLeft = left + PAD;
  const innerRight = left + width - PAD;
  const innerWidth = innerRight - innerLeft;

  const text = (
    value,
    x,
    y,
    { size = 7.5, color = colors.muted, font = fonts.sans, w = innerWidth, align = 'left' } = {},
  ) => {
    doc
      .save()
      .font(font)
      .fontSize(size)
      .fillColor(color)
      .text(value, x, y, { width: w, align, lineBreak: false })
      .restore();
  };
  /** Shortens `value` with "..." so it fits `maxWidth`; trims the base text, then adds the ellipsis once. */
  const fit = (value, maxWidth, size = 7.5) => {
    doc.font(fonts.sans).fontSize(size);
    if (doc.widthOfString(value) <= maxWidth) return value;
    let base = value;
    while (base.length > 1 && doc.widthOfString(`${base}...`) > maxWidth) base = base.slice(0, -1);
    return `${base.trimEnd()}...`;
  };

  doc
    .save()
    .roundedRect(left, top, width, height, 4)
    .lineWidth(0.75)
    .strokeColor(colors.rule)
    .stroke()
    .restore();

  let y = top + PAD;
  if (chart.title) {
    text(fit(chart.title, innerWidth, 10.5), innerLeft, y + 2, {
      size: 10.5,
      color: colors.ink,
      font: fonts.heading,
    });
    y += TITLE_H;
  }

  if (isPie(chart)) {
    drawPie({ doc, text, fit, chart, colors, left: innerLeft, right: innerRight, top: y });
  } else {
    if (chart.series.length > 1) {
      drawLegend({ doc, text, fit, chart, colors, x: innerLeft, y: y + 2, maxWidth: innerWidth });
      y += LEGEND_H;
    }
    drawAxes({ doc, text, fit, chart, colors, left: innerLeft, right: innerRight, top: y + 6 });
  }

  if (chart.caption) {
    text(fit(chart.caption, innerWidth, 8), innerLeft, top + height - PAD - 9, {
      size: 8,
      font: fonts.italic,
    });
  }

  doc.x = left;
  doc.y = top + height + 14;
};

const drawLegend = ({ doc, text, fit, chart, colors, x, y, maxWidth }) => {
  let cursor = x;
  chart.series.forEach((series, index) => {
    const label = fit(series.name, Math.min(130, maxWidth / chart.series.length - 20), 8);
    doc
      .save()
      .rect(cursor, y + 1, 8, 8)
      .fill(colorOf(index))
      .restore();
    text(label, cursor + 12, y, { size: 8, color: colors.body, w: 140 });
    doc.font('Helvetica').fontSize(8);
    cursor += 12 + doc.widthOfString(label) + 16;
  });
};

const drawAxes = ({ doc, text, fit, chart, colors, left, right, top }) => {
  const isBar = chart.type === 'bar';
  const all = chart.series.flatMap((series) => series.values);
  const scale = niceScale(Math.min(...all), Math.max(...all), { includeZero: isBar });

  const tickLabels = scale.ticks.map((tick) => formatValue(tick, chart.unit));
  doc.font('Helvetica').fontSize(7.5);
  const axisWidth = Math.max(...tickLabels.map((label) => doc.widthOfString(label))) + 8;

  const plotLeft = left + axisWidth;
  const plotTop = top;
  const plotBottom = top + PLOT_H;
  const yFor = (value) =>
    plotBottom - ((value - scale.min) / (scale.max - scale.min)) * (plotBottom - plotTop);

  scale.ticks.forEach((tick, index) => {
    const lineY = yFor(tick);
    doc
      .save()
      .moveTo(plotLeft, lineY)
      .lineTo(right, lineY)
      .lineWidth(tick === 0 ? 1 : 0.5)
      .strokeColor(tick === 0 ? AXIS : GRID)
      .stroke()
      .restore();
    text(tickLabels[index], left, lineY - 4, { w: axisWidth - 5, align: 'right' });
  });

  const n = chart.labels.length;
  const slot = (right - plotLeft) / n;
  const seriesCount = chart.series.length;
  const showValues = isBar ? n * seriesCount <= 14 : seriesCount === 1 && n <= 12;

  chart.labels.forEach((label, index) => {
    text(fit(label, slot - 3), plotLeft + index * slot, plotBottom + 6, {
      w: slot,
      align: 'center',
    });
  });

  if (isBar) {
    const group = Math.min(slot * 0.72, 30 * seriesCount);
    const barWidth = group / seriesCount;
    chart.series.forEach((series, s) => {
      series.values.forEach((value, i) => {
        const x = plotLeft + i * slot + (slot - group) / 2 + s * barWidth;
        const yTop = yFor(Math.max(value, 0));
        const yBottom = yFor(Math.min(value, 0));
        doc
          .save()
          .rect(x, yTop, Math.max(barWidth - 1, 1), Math.max(yBottom - yTop, 0.5))
          .fill(colorOf(s))
          .restore();
        if (showValues) {
          const label = formatValue(value, chart.unit);
          text(label, x - 10, value >= 0 ? yTop - 9 : yBottom + 2, {
            size: 7,
            color: colors.body,
            w: barWidth + 19,
            align: 'center',
          });
        }
      });
    });
  } else {
    chart.series.forEach((series, s) => {
      const points = series.values.map((value, i) => [plotLeft + i * slot + slot / 2, yFor(value)]);
      doc.save().lineWidth(2).lineJoin('round').strokeColor(colorOf(s));
      points.forEach(([x, y], i) => (i === 0 ? doc.moveTo(x, y) : doc.lineTo(x, y)));
      doc.stroke().restore();
      points.forEach(([x, y], i) => {
        doc.save().circle(x, y, 2.6).fill(colorOf(s)).restore();
        if (showValues)
          text(formatValue(series.values[i], chart.unit), x - 25, y - 12, {
            size: 7,
            color: colors.body,
            w: 50,
            align: 'center',
          });
      });
    });
  }
};

const drawPie = ({ doc, text, fit, chart, colors, left, right, top }) => {
  const { values } = chart.series[0];
  const total = values.reduce((sum, value) => sum + value, 0);
  const cx = left + PIE_RADIUS + 8;
  const cy = top + PIE_RADIUS + 4;
  const point = (angle) => [cx + PIE_RADIUS * Math.cos(angle), cy + PIE_RADIUS * Math.sin(angle)];

  let start = -Math.PI / 2;
  values.forEach((value, index) => {
    if (value <= 0) return;
    const sweep = (value / total) * Math.PI * 2;
    doc.save();
    if (sweep >= Math.PI * 2 - 1e-6) {
      doc.circle(cx, cy, PIE_RADIUS).fill(colorOf(index));
    } else {
      const [x1, y1] = point(start);
      const [x2, y2] = point(start + sweep);
      doc
        .path(
          `M ${cx} ${cy} L ${x1} ${y1} A ${PIE_RADIUS} ${PIE_RADIUS} 0 ${sweep > Math.PI ? 1 : 0} 1 ${x2} ${y2} Z`,
        )
        .lineWidth(1)
        .fillColor(colorOf(index))
        .strokeColor('#ffffff')
        .fillAndStroke();
    }
    doc.restore();
    start += sweep;
  });
  if (chart.type === 'doughnut')
    doc
      .save()
      .circle(cx, cy, PIE_RADIUS * 0.56)
      .fill('#ffffff')
      .restore();

  const legendX = cx + PIE_RADIUS + 30;
  const legendWidth = right - legendX;
  const rowHeight = 16;
  let rowY = cy - (chart.labels.length * rowHeight) / 2;
  chart.labels.forEach((label, index) => {
    doc
      .save()
      .rect(legendX, rowY + 1, 8, 8)
      .fill(colorOf(index))
      .restore();
    // With a % unit the value already is the share; otherwise show both.
    const share = `${Math.round((values[index] / total) * 100)}%`;
    const detail =
      chart.unit === '%'
        ? formatValue(values[index], '%')
        : `${formatValue(values[index], chart.unit)}  ${share}`;
    text(fit(label, legendWidth - 80, 8.5), legendX + 13, rowY, {
      size: 8.5,
      color: colors.body,
      w: legendWidth - 80,
    });
    text(detail, legendX + legendWidth - 66, rowY, { size: 8.5, w: 66, align: 'right' });
    rowY += rowHeight;
  });
};
