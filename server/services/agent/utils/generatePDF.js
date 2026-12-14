import PDFDocument from "pdfkit";
import { normalizeChart } from "./charts.js";
import { chartHeight, drawChart } from "./pdfCharts.js";

const BRAND = "Omnexa AI";
const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGINS = { top: 84, bottom: 72, left: 64, right: 64 };
const LEFT = MARGINS.left;
const RIGHT = PAGE_WIDTH - MARGINS.right;
const CONTENT_WIDTH = RIGHT - LEFT;

const COLORS = {
  ink: "#111827",
  body: "#1f2937",
  muted: "#6b7280",
  accent: "#312e81",
  rule: "#d1d5db",
  tint: "#f3f4f6",
  white: "#ffffff",
};

const TONES = {
  note: { bar: "#312e81", fill: "#eef2ff" },
  warning: { bar: "#b45309", fill: "#fffbeb" },
  success: { bar: "#047857", fill: "#ecfdf5" },
};

const SYMBOLS = {
  "→": "->",
  "←": "<-",
  "↔": "<->",
  "⇒": "=>",
  "≥": ">=",
  "≤": "<=",
  "≠": "!=",
  "≈": "~",
  "✓": "+",
  "✔": "+",
  "✗": "x",
  "✘": "x",
  "−": "-",
  "\u00a0": " ",
  "\u2009": " ",
  "\u202f": " ",
  "\u2011": "-",
  "\u200b": "",
};

const UNSUPPORTED =
  /[^\n\t\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201A\u201C\u201D\u201E\u2020\u2021\u2022\u2026\u2030\u2039\u203A\u20AC\u2122\u0152\u0153\u0160\u0161\u0178\u017D\u017E\u0192\u02C6\u02DC]/gu;

const toWinAnsi = (text) =>
  text
    .replace(/₹\s*/g, "Rs. ")
    .replace(/[→←↔⇒≥≤≠≈✓✔✗✘−\u00a0\u2009\u202f\u2011\u200b]/g, (char) => SYMBOLS[char])
    .replace(UNSUPPORTED, "?");

const sanitize = (value) => {
  if (typeof value === "string") return toWinAnsi(value);
  // Image bytes must pass through untouched.
  if (Buffer.isBuffer(value)) return value;
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, sanitize(item)]));
  }
  return value;
};

const INLINE = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`)/;

const parseInline = (text) =>
  String(text ?? "")
    .split(INLINE)
    .filter(Boolean)
    .map((part) => {
      if (/^\*\*.+\*\*$/.test(part)) return { text: part.slice(2, -2), style: "bold" };
      if (/^`.+`$/.test(part)) return { text: part.slice(1, -1), style: "mono" };
      if (/^\*.+\*$/.test(part)) return { text: part.slice(1, -1), style: "italic" };
      return { text: part, style: "body" };
    });

const stripInline = (text) =>
  parseInline(text)
    .map((segment) => segment.text)
    .join("");

const parseMarkdown = (input) => {
  const lines = String(input ?? "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];

  const isBullet = (line) => /^\s*[-*•]\s+\S/.test(line);
  const isNumbered = (line) => /^\s*\d+[.)]\s+\S/.test(line);
  const isTable = (line) => /^\s*\|.+\|\s*$/.test(line);
  const isQuote = (line) => /^\s*>/.test(line);
  const isHeading = (line) => /^\s{0,3}#{1,6}\s+\S/.test(line);
  const isFence = (line) => /^\s*```/.test(line);
  const isSeparator = (line) => /^\s*\|(\s*:?-{3,}:?\s*\|)+\s*$/.test(line);
  const startsBlock = (line) =>
    !line.trim() || isBullet(line) || isNumbered(line) || isTable(line) || isQuote(line) || isHeading(line) || isFence(line);

  let index = 0;
  while (index < lines.length) {
    const line = lines[index];

    if (!line.trim()) {
      index += 1;
      continue;
    }

    if (isFence(line)) {
      const code = [];
      index += 1;
      while (index < lines.length && !isFence(lines[index])) {
        code.push(lines[index]);
        index += 1;
      }
      index += 1;
      blocks.push({ type: "code", text: code.join("\n") });
      continue;
    }

    if (isHeading(line)) {
      blocks.push({ type: "heading", text: line.replace(/^\s*#{1,6}\s+/, "").replace(/\s+#+\s*$/, "") });
      index += 1;
      continue;
    }

    if (isTable(line)) {
      const rows = [];
      while (index < lines.length && isTable(lines[index])) {
        rows.push(lines[index]);
        index += 1;
      }
      const parsed = rows
        .filter((row) => !isSeparator(row))
        .map((row) =>
          row
            .trim()
            .replace(/^\||\|$/g, "")
            .split("|")
            .map((cell) => cell.trim())
        );
      if (parsed.length) blocks.push({ type: "table", headers: parsed[0], rows: parsed.slice(1) });
      continue;
    }

    if (isBullet(line) || isNumbered(line)) {
      const ordered = isNumbered(line);
      const items = [];
      while (index < lines.length) {
        const current = lines[index];
        if (isBullet(current) || isNumbered(current)) {
          const indent = /^\s*/.exec(current)[0].length;
          items.push({
            text: current.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim(),
            level: indent >= 2 ? 1 : 0,
          });
        } else if (current.trim() && /^\s{2,}/.test(current) && items.length) {
          items[items.length - 1].text += ` ${current.trim()}`;
        } else {
          break;
        }
        index += 1;
      }
      blocks.push({ type: ordered ? "numbered" : "bullets", items });
      continue;
    }

    if (isQuote(line)) {
      const quote = [];
      while (index < lines.length && isQuote(lines[index])) {
        quote.push(lines[index].replace(/^\s*>\s?/, ""));
        index += 1;
      }
      blocks.push({ type: "callout", text: quote.join(" ").trim() });
      continue;
    }

    const paragraph = [];
    while (index < lines.length && !startsBlock(lines[index])) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    if (paragraph.length) blocks.push({ type: "paragraph", text: paragraph.join(" ") });
    else index += 1;
  }

  return blocks;
};

const toBlocks = (section) => {
  const blocks = [];
  const content = section.content ?? section.body;

  if (typeof content === "string") {
    blocks.push(...parseMarkdown(content));
  } else if (Array.isArray(content)) {
    content.forEach((item) => {
      if (typeof item === "string") blocks.push(...parseMarkdown(item));
      else if (item && typeof item === "object") blocks.push(item);
    });
  }

  (section.paragraphs || []).forEach((text) => blocks.push({ type: "paragraph", text }));
  if (section.bullets?.length) blocks.push({ type: "bullets", items: section.bullets });
  if (section.numbered?.length) blocks.push({ type: "numbered", items: section.numbered });
  if (section.table) blocks.push({ type: "table", ...section.table });
  if (section.callout) blocks.push({ type: "callout", ...section.callout });
  if (section.chart) {
    // A chart the model got wrong is dropped; the section still renders.
    const chart = normalizeChart(section.chart);
    if (chart) blocks.push({ type: "chart", chart: sanitize(chart) });
  }
  (section.images || []).forEach((item) => {
    if (item?.buffer) blocks.push({ type: "image", buffer: item.buffer, caption: item.caption });
    // A diagram that could not be drawn keeps its source, so nothing is lost.
    else if (item?.code) blocks.push({ type: "diagramSource", code: item.code, caption: item.caption });
  });

  return blocks;
};

const prepareSections = (rawSections, numbered, parentNumber = "", level = 1, counter = { id: 0 }) => {
  let index = 0;
  return (Array.isArray(rawSections) ? rawSections : []).map((raw) => {
    const heading = String(raw?.heading ?? raw?.title ?? "").trim();
    let number = "";
    if (heading) {
      index += 1;
      if (numbered) number = parentNumber ? `${parentNumber}.${index}` : `${index}`;
    }
    counter.id += 1;
    return {
      id: `section-${counter.id}`,
      heading,
      number,
      level: Math.min(level, 3),
      blocks: toBlocks(raw || {}),
      children: prepareSections(raw?.subsections ?? raw?.children, numbered, number, level + 1, counter),
    };
  });
};

const flattenHeadings = (sections) =>
  sections.flatMap((section) => [
    ...(section.heading && section.level <= 2 ? [section] : []),
    ...flattenHeadings(section.children),
  ]);

const formatDate = (value) => {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
};

const createFonts = (doc, custom = {}) => {
  const fonts = {
    body: "Times-Roman",
    bold: "Times-Bold",
    italic: "Times-Italic",
    mono: "Courier",
    heading: "Helvetica-Bold",
    sans: "Helvetica",
    title: "Times-Bold",
  };
  Object.keys(fonts).forEach((key) => {
    if (custom[key]) {
      const name = `custom-${key}`;
      doc.registerFont(name, custom[key]);
      fonts[key] = name;
    }
  });
  if (custom.bold && !custom.title) fonts.title = fonts.bold;
  return fonts;
};

const setFill = (ctx, color) => {
  ctx.fill = color;
  ctx.doc.fillColor(color);
};

const ensure = (ctx, height) => {
  const { doc } = ctx;
  if (doc.y + height > doc.page.height - doc.page.margins.bottom) doc.addPage();
};

const isAtTop = (doc) => doc.y <= doc.page.margins.top + 0.5;

const measure = (ctx, text, width, size, lineGap, font = ctx.fonts.body) => {
  ctx.doc.font(font).fontSize(size);
  return ctx.doc.heightOfString(stripInline(text), { width, lineGap });
};

const writeRich = (ctx, text, x, y, { size = 11, color = COLORS.body, ...layout } = {}) => {
  const { doc, fonts } = ctx;
  const segments = parseInline(text);
  setFill(ctx, color);
  segments.forEach((segment, index) => {
    doc.font(fonts[segment.style]).fontSize(segment.style === "mono" ? size - 1.5 : size);
    const position = index === 0 ? [x, y] : [];
    doc.text(segment.text, ...position, { ...layout, continued: index < segments.length - 1 });
  });
};

const drawRule = (doc, y, { x1 = LEFT, x2 = RIGHT, color = COLORS.rule, width = 0.75 } = {}) => {
  doc.save().moveTo(x1, y).lineTo(x2, y).lineWidth(width).strokeColor(color).stroke().restore();
};

const titleBlock = (ctx, spec) => {
  const { doc, fonts } = ctx;
  doc.y = MARGINS.top + 38;
  setFill(ctx, COLORS.ink);
  doc.font(fonts.title).fontSize(26).text(spec.title, LEFT, doc.y, {
    width: CONTENT_WIDTH,
    align: "center",
    lineGap: 4,
  });

  if (spec.subtitle) {
    doc.y += 6;
    setFill(ctx, COLORS.muted);
    doc.font(fonts.italic).fontSize(13).text(spec.subtitle, LEFT, doc.y, {
      width: CONTENT_WIDTH,
      align: "center",
      lineGap: 3,
    });
  }

  doc.y += 16;
  const center = PAGE_WIDTH / 2;
  drawRule(doc, doc.y, { x1: center - 28, x2: center + 28, color: COLORS.accent, width: 2.5 });
  doc.y += 26;
  doc.x = LEFT;
};

const metaBand = (ctx, items) => {
  if (!items.length) return;
  const { doc, fonts } = ctx;
  const perRow = Math.min(items.length, 4);
  const columnWidth = CONTENT_WIDTH / perRow;

  ensure(ctx, 70);
  drawRule(doc, doc.y);
  let y = doc.y + 12;

  for (let start = 0; start < items.length; start += perRow) {
    const row = items.slice(start, start + perRow);
    let rowHeight = 0;

    row.forEach(([label, value], column) => {
      const x = LEFT + column * columnWidth;
      setFill(ctx, COLORS.muted);
      doc.font(fonts.sans).fontSize(8).text(label, x, y, { width: columnWidth - 10, lineBreak: false });
      setFill(ctx, COLORS.ink);
      doc.font(fonts.body).fontSize(11);
      const height = doc.heightOfString(String(value), { width: columnWidth - 10 });
      doc.text(String(value), x, y + 13, { width: columnWidth - 10 });
      rowHeight = Math.max(rowHeight, 13 + height);
    });

    y += rowHeight + 8;
  }

  drawRule(doc, y);
  doc.x = LEFT;
  doc.y = y + 22;
};

const callout = (ctx, { title, text, tone = "note" }) => {
  const { doc, fonts } = ctx;
  const style = TONES[tone] || TONES.note;
  const padding = 11;
  const barWidth = 3.5;
  const innerWidth = CONTENT_WIDTH - padding * 2 - barWidth;
  const body = stripInline(text ?? "");

  doc.font(fonts.body).fontSize(10.5);
  const bodyHeight = doc.heightOfString(body, { width: innerWidth, lineGap: 3 });
  let titleHeight = 0;
  if (title) {
    doc.font(fonts.heading).fontSize(10);
    titleHeight = doc.heightOfString(title, { width: innerWidth }) + 5;
  }

  const height = padding * 2 + titleHeight + bodyHeight;
  ensure(ctx, height);
  const y = doc.y;

  doc.save().rect(LEFT, y, CONTENT_WIDTH, height).fill(style.fill).restore();
  doc.save().rect(LEFT, y, barWidth, height).fill(style.bar).restore();

  let textY = y + padding;
  const textX = LEFT + barWidth + padding;
  if (title) {
    setFill(ctx, style.bar);
    doc.font(fonts.heading).fontSize(10).text(title, textX, textY, { width: innerWidth });
    textY += titleHeight;
  }
  setFill(ctx, COLORS.body);
  doc.font(fonts.body).fontSize(10.5).text(body, textX, textY, { width: innerWidth, lineGap: 3 });

  doc.x = LEFT;
  doc.y = y + height + 14;
};

const tocBlock = (ctx, entries, pages) => {
  const { doc, fonts } = ctx;
  ensure(ctx, 70);
  setFill(ctx, COLORS.accent);
  doc.font(fonts.heading).fontSize(12).text("Contents", LEFT, doc.y, { width: CONTENT_WIDTH });
  doc.y += 4;
  drawRule(doc, doc.y, { color: COLORS.accent, width: 0.75 });
  doc.y += 10;

  entries.forEach((entry, index) => {
    ensure(ctx, 20);
    const top = entry.level === 1;
    const indent = top ? 0 : 18;
    const size = top ? 11 : 10.5;
    const y = doc.y;
    const pageText = pages[index] ? String(pages[index]) : "";
    const label = entry.number ? `${entry.number}   ${entry.heading}` : entry.heading;

    doc.font(top ? fonts.bold : fonts.body).fontSize(size);
    const pageWidth = doc.widthOfString(pageText || "00");
    const maxLabel = CONTENT_WIDTH - indent - pageWidth - 30;
    let shown = label;
    while (shown.length > 1 && doc.widthOfString(shown) > maxLabel) shown = shown.slice(0, -1);
    if (shown !== label) shown = `${shown.trimEnd()}...`;

    setFill(ctx, top ? COLORS.ink : COLORS.body);
    doc.text(shown, LEFT + indent, y, { lineBreak: false });
    const labelWidth = doc.widthOfString(shown);

    doc.font(fonts.body).fontSize(size);
    const leader = ". ";
    const leaderWidth = doc.widthOfString(leader);
    const start = LEFT + indent + labelWidth + 8;
    const end = RIGHT - pageWidth - 8;
    const count = Math.floor((end - start) / leaderWidth);
    if (count > 0) {
      setFill(ctx, COLORS.muted);
      doc.text(leader.repeat(count), end - count * leaderWidth, y, { lineBreak: false });
    }

    setFill(ctx, top ? COLORS.ink : COLORS.body);
    doc.font(top ? fonts.bold : fonts.body).fontSize(size);
    doc.text(pageText, RIGHT - pageWidth, y, { lineBreak: false });
    doc.goTo(LEFT, y - 2, CONTENT_WIDTH, size + 6, entry.id);

    doc.y = y + (top ? 19 : 17);
  });

  doc.x = LEFT;
  doc.y += 14;
};

const sectionHeading = (ctx, section) => {
  const { doc, fonts } = ctx;
  const size = section.level === 1 ? 15 : section.level === 2 ? 12.5 : 11.5;
  const label = section.number ? `${section.number}   ${section.heading}` : section.heading;

  ensure(ctx, size * 2 + 70);
  if (!isAtTop(doc)) doc.y += section.level === 1 ? 20 : 12;

  doc.addNamedDestination(section.id, "XYZ", 0, doc.y);
  if (section.level <= 2) ctx.headings.push({ id: section.id, page: doc.bufferedPageRange().count });

  const outlineLabel = label.replace(/\s+/g, " ");
  if (section.level === 1) ctx.outlineTop = doc.outline.addItem(outlineLabel);
  else if (ctx.outlineTop) ctx.outlineTop.addItem(outlineLabel);

  setFill(ctx, section.level === 1 ? COLORS.accent : COLORS.ink);
  doc.font(fonts.heading).fontSize(size).text(label, LEFT, doc.y, { width: CONTENT_WIDTH });

  if (section.level === 1) {
    doc.y += 4;
    drawRule(doc, doc.y, { color: COLORS.accent, width: 0.75 });
    doc.y += 11;
  } else {
    doc.y += 6;
  }
  doc.x = LEFT;
};

const subheading = (ctx, text) => {
  const { doc, fonts } = ctx;
  ensure(ctx, 60);
  if (!isAtTop(doc)) doc.y += 6;
  setFill(ctx, COLORS.ink);
  doc.font(fonts.heading).fontSize(11).text(stripInline(text), LEFT, doc.y, { width: CONTENT_WIDTH });
  doc.x = LEFT;
  doc.y += 5;
};

const paragraph = (ctx, text) => {
  const { doc } = ctx;
  const lineGap = 3.5;
  const height = measure(ctx, text, CONTENT_WIDTH, 11, lineGap);
  ensure(ctx, Math.min(height, 54));
  writeRich(ctx, text, LEFT, doc.y, { size: 11, width: CONTENT_WIDTH, lineGap });
  doc.x = LEFT;
  doc.y += 9;
};

const list = (ctx, items, ordered) => {
  const { doc, fonts } = ctx;
  const counters = [0, 0];

  items.forEach((raw) => {
    const item = typeof raw === "string" ? { text: raw, level: 0 } : { text: String(raw?.text ?? ""), level: raw?.level ?? 0 };
    const level = item.level >= 1 ? 1 : 0;
    const markerX = LEFT + 6 + level * 20;
    const textX = markerX + 20;
    const width = RIGHT - textX;
    const lineGap = 3;
    const height = measure(ctx, item.text, width, 11, lineGap);

    ensure(ctx, height + 2);
    const y = doc.y;

    let marker = level === 0 ? "\u2022" : "\u2013";
    if (ordered) {
      if (level === 0) {
        counters[0] += 1;
        counters[1] = 0;
        marker = `${counters[0]}.`;
      } else {
        counters[1] += 1;
        marker = `${String.fromCharCode(96 + ((counters[1] - 1) % 26) + 1)}.`;
      }
    }

    setFill(ctx, COLORS.accent);
    doc.font(ordered ? fonts.bold : fonts.body).fontSize(11);
    doc.text(marker, markerX - 4, y, { width: 18, align: "right", lineBreak: false });
    writeRich(ctx, item.text, textX, y, { size: 11, width, lineGap });
    doc.x = LEFT;
    doc.y = Math.max(doc.y, y + height) + 4;
  });

  doc.y += 6;
};

const NUMERIC = /^[\s$€£¥+\-(]*(?:Rs\.?\s*)?[\d.,]+\s?%?\)?$/;

const table = (ctx, block) => {
  const { doc, fonts } = ctx;
  const headers = (block.headers || []).map((cell) => stripInline(cell));
  const rows = (block.rows || []).map((row) => row.map((cell) => stripInline(cell)));
  const columnCount = Math.max(headers.length, ...rows.map((row) => row.length), 0);
  if (!columnCount) return;

  const padX = 7;
  const padY = 5;
  const lineGap = 1.5;

  const weights = Array.from({ length: columnCount }, (_, column) => {
    const longest = Math.max(...[headers[column], ...rows.map((row) => row[column])].map((cell) => (cell || "").length), 4);
    return Math.min(Math.max(Math.sqrt(longest), 2.4), 7);
  });
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const widths = weights.map((weight) => (CONTENT_WIDTH * weight) / total);

  const numeric = Array.from({ length: columnCount }, (_, column) => {
    const values = rows.map((row) => row[column]).filter(Boolean);
    return values.length > 0 && values.every((value) => NUMERIC.test(value));
  });

  const rowHeight = (cells, font, size) => {
    doc.font(font).fontSize(size);
    const heights = widths.map((width, column) =>
      doc.heightOfString(cells[column] || " ", { width: width - padX * 2, lineGap })
    );
    return Math.max(...heights) + padY * 2;
  };

  const drawRow = (cells, y, height, { header = false, stripe = false } = {}) => {
    if (header) doc.save().rect(LEFT, y, CONTENT_WIDTH, height).fill(COLORS.accent).restore();
    else if (stripe) doc.save().rect(LEFT, y, CONTENT_WIDTH, height).fill(COLORS.tint).restore();

    let x = LEFT;
    widths.forEach((width, column) => {
      setFill(ctx, header ? COLORS.white : COLORS.body);
      doc.font(header ? fonts.heading : fonts.body).fontSize(header ? 9 : 10);
      doc.text(cells[column] || "", x + padX, y + padY, {
        width: width - padX * 2,
        lineGap,
        align: numeric[column] ? "right" : "left",
      });
      x += width;
    });

    if (!header) drawRule(doc, y + height, { color: COLORS.rule, width: 0.5 });
  };

  const headerHeight = headers.length ? rowHeight(headers, fonts.heading, 9) : 0;
  const heights = rows.map((row) => rowHeight(row, fonts.body, 10));
  const caption = block.caption ? `Table ${(ctx.tables += 1)}. ${stripInline(block.caption)}` : "";

  let captionHeight = 0;
  if (caption) {
    doc.font(fonts.italic).fontSize(10);
    captionHeight = doc.heightOfString(caption, { width: CONTENT_WIDTH }) + 6;
  }

  const tableHeight = captionHeight + headerHeight + heights.reduce((sum, height) => sum + height, 0);
  ensure(ctx, tableHeight <= 380 ? tableHeight : captionHeight + headerHeight + (heights[0] || 0));

  if (caption) {
    setFill(ctx, COLORS.muted);
    doc.font(fonts.italic).fontSize(10).text(caption, LEFT, doc.y, { width: CONTENT_WIDTH });
    doc.y += 6;
  }

  let y = doc.y;
  if (headers.length) {
    drawRow(headers, y, headerHeight, { header: true });
    y += headerHeight;
  }

  rows.forEach((row, index) => {
    if (y + heights[index] > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
      y = doc.y;
      if (headers.length) {
        drawRow(headers, y, headerHeight, { header: true });
        y += headerHeight;
      }
    }
    drawRow(row, y, heights[index], { stripe: index % 2 === 1 });
    y += heights[index];
  });

  doc.x = LEFT;
  doc.y = y + 16;
};

const codeBlock = (ctx, text) => {
  const { doc, fonts } = ctx;
  const padX = 11;
  const width = CONTENT_WIDTH - padX * 2;
  const lines = String(text ?? "").replace(/\t/g, "  ").split("\n");

  ensure(ctx, 50);
  lines.forEach((line, index) => {
    doc.font(fonts.mono).fontSize(9);
    const height = doc.heightOfString(line || " ", { width, lineGap: 1.5 });
    const padTop = index === 0 ? 9 : 0;
    const padBottom = index === lines.length - 1 ? 9 : 0;
    const full = height + padTop + padBottom;

    ensure(ctx, full);
    const y = doc.y;
    doc.save().rect(LEFT, y, CONTENT_WIDTH, full).fill(COLORS.tint).restore();
    setFill(ctx, COLORS.ink);
    doc.font(fonts.mono).fontSize(9).text(line || " ", LEFT + padX, y + padTop, { width, lineGap: 1.5 });
    doc.x = LEFT;
    doc.y = y + full;
  });

  doc.y += 14;
};

const signatures = (ctx, people) => {
  if (!people.length) return;
  const { doc, fonts } = ctx;
  const perRow = Math.min(people.length, 3);
  const gap = 28;
  const columnWidth = (CONTENT_WIDTH - gap * (perRow - 1)) / perRow;

  for (let start = 0; start < people.length; start += perRow) {
    ensure(ctx, 110);
    doc.y += start === 0 ? 40 : 30;
    const y = doc.y + 34;
    people.slice(start, start + perRow).forEach((person, column) => {
      const x = LEFT + column * (columnWidth + gap);
      drawRule(doc, y, { x1: x, x2: x + columnWidth, color: COLORS.ink, width: 0.75 });
      setFill(ctx, COLORS.ink);
      doc.font(fonts.heading).fontSize(10).text(String(person.name || ""), x, y + 6, { width: columnWidth });
      if (person.role) {
        setFill(ctx, COLORS.muted);
        doc.font(fonts.body).fontSize(10).text(String(person.role), x, doc.y + 1, { width: columnWidth });
      }
    });
    doc.y = y + 50;
  }
  doc.x = LEFT;
};

const FIGURE_MAX_HEIGHT = 330;
const FIGURE_CAPTION_SIZE = 9;

const openImage = (doc, buffer) => {
  try {
    return doc.openImage(buffer);
  } catch {
    return null;
  }
};

// Fit inside the text column and a maximum height, never blowing small images up past 1.5x.
const figureSize = (image) => {
  const scale = Math.min(CONTENT_WIDTH / image.width, FIGURE_MAX_HEIGHT / image.height, 1.5);
  return { width: image.width * scale, height: image.height * scale };
};

const figureHeight = (ctx, block) => {
  const image = openImage(ctx.doc, block.buffer);
  return image ? figureSize(image).height + (block.caption ? 30 : 16) : 0;
};

const figure = (ctx, block) => {
  const { doc, fonts } = ctx;
  const image = openImage(doc, block.buffer);
  if (!image) return;
  const { width, height } = figureSize(image);
  const captionHeight = block.caption
    ? (doc.font(fonts.italic).fontSize(FIGURE_CAPTION_SIZE), doc.heightOfString(block.caption, { width: CONTENT_WIDTH }) + 6)
    : 0;

  ensure(ctx, height + captionHeight + 22);
  const y = doc.y + 4;
  const x = LEFT + (CONTENT_WIDTH - width) / 2;
  doc.save().roundedRect(x - 6, y - 6, width + 12, height + 12, 3).lineWidth(0.5).strokeColor(COLORS.rule).stroke().restore();
  doc.image(block.buffer, x, y, { width, height });
  doc.x = LEFT;
  doc.y = y + height + 12;

  if (block.caption) {
    setFill(ctx, COLORS.muted);
    doc.font(fonts.italic).fontSize(FIGURE_CAPTION_SIZE).text(block.caption, LEFT, doc.y, { width: CONTENT_WIDTH, align: "center" });
    doc.x = LEFT;
  }
  doc.y += 14;
};

const diagramSource = (ctx, block) => {
  if (block.caption) paragraph(ctx, `*${block.caption}*`);
  codeBlock(ctx, block.code);
};

const renderBlock = (ctx, block) => {
  switch (block?.type) {
    case "bullets":
      list(ctx, block.items || [], false);
      break;
    case "numbered":
      list(ctx, block.items || [], true);
      break;
    case "table":
      table(ctx, block);
      break;
    case "callout":
      callout(ctx, block);
      break;
    case "chart":
      drawChart(ctx, block.chart, { left: LEFT, width: CONTENT_WIDTH, ensure, colors: COLORS });
      break;
    case "image":
      figure(ctx, block);
      break;
    case "diagramSource":
      diagramSource(ctx, block);
      break;
    case "code":
      codeBlock(ctx, block.text);
      break;
    case "heading":
      subheading(ctx, block.text);
      break;
    default:
      if (typeof block?.text === "string") paragraph(ctx, block.text);
  }
};

const renderSection = (ctx, section) => {
  // Keep a heading together with its chart: if heading + intro + chart cannot
  // fit on this page, start the section on a new page instead of stranding it.
  const chartBlock = section.blocks.find((block) => block.type === "chart");
  if (chartBlock && !isAtTop(ctx.doc)) ensure(ctx, 110 + chartHeight(chartBlock.chart));
  // A heading must not be stranded above a picture that moves to the next page.
  const pictureBlock = section.blocks.find((block) => block.type === "image");
  if (pictureBlock && !chartBlock && section.blocks[0] === pictureBlock && !isAtTop(ctx.doc)) {
    ensure(ctx, 80 + figureHeight(ctx, pictureBlock));
  }
  if (section.heading) sectionHeading(ctx, section);
  section.blocks.forEach((block) => renderBlock(ctx, block));
  section.children.forEach((child) => renderSection(ctx, child));
};

const endMark = (ctx) => {
  const { doc, fonts } = ctx;
  ensure(ctx, 40);
  doc.y += 18;
  const y = doc.y;
  const center = PAGE_WIDTH / 2;
  drawRule(doc, y + 5, { x1: LEFT, x2: center - 62 });
  drawRule(doc, y + 5, { x1: center + 62, x2: RIGHT });
  setFill(ctx, COLORS.muted);
  doc.font(fonts.sans).fontSize(8).text("End of document", LEFT, y, { width: CONTENT_WIDTH, align: "center", lineBreak: false });
};

const decoratePages = (ctx, spec) => {
  const { doc, fonts } = ctx;
  const { start, count } = doc.bufferedPageRange();

  for (let index = 0; index < count; index += 1) {
    doc.switchToPage(start + index);
    const { margins } = doc.page;
    const saved = { top: margins.top, bottom: margins.bottom };
    margins.top = 0;
    margins.bottom = 0;

    if (index === 0) {
      setFill(ctx, COLORS.accent);
      doc.font(fonts.heading).fontSize(10).text(BRAND.toUpperCase(), LEFT, 40, {
        characterSpacing: 2.5,
        lineBreak: false,
      });
      if (spec.documentType) {
        setFill(ctx, COLORS.muted);
        doc.font(fonts.sans).fontSize(9).text(spec.documentType, LEFT, 41, {
          width: CONTENT_WIDTH,
          align: "right",
          lineBreak: false,
        });
      }
      drawRule(doc, 58, { color: COLORS.accent, width: 1.5 });
    } else {
      setFill(ctx, COLORS.muted);
      doc.font(fonts.sans).fontSize(8.5);
      let shown = spec.title;
      while (shown.length > 1 && doc.widthOfString(shown) > CONTENT_WIDTH - 110) shown = shown.slice(0, -1);
      if (shown !== spec.title) shown = `${shown.trimEnd()}...`;
      doc.text(shown, LEFT, 40, { lineBreak: false });
      doc.text(BRAND, LEFT, 40, { width: CONTENT_WIDTH, align: "right", lineBreak: false });
      drawRule(doc, 56);
    }

    drawRule(doc, PAGE_HEIGHT - 54);
    setFill(ctx, COLORS.muted);
    doc.font(fonts.sans).fontSize(8);
    doc.text(spec.footer, LEFT, PAGE_HEIGHT - 44, { lineBreak: false });
    doc.text(`Page ${index + 1} of ${count}`, LEFT, PAGE_HEIGHT - 44, {
      width: CONTENT_WIDTH,
      align: "right",
      lineBreak: false,
    });

    margins.top = saved.top;
    margins.bottom = saved.bottom;
  }
};

const render = (spec, pages = []) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: MARGINS,
      bufferPages: true,
      lang: "en-US",
      displayTitle: true,
      info: Object.fromEntries(
        Object.entries({
          Title: spec.title,
          Author: spec.author,
          Subject: spec.subtitle,
          Keywords: spec.keywords,
          Creator: BRAND,
          Producer: BRAND,
        }).filter(([, value]) => value)
      ),
    });

    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("error", reject);

    const ctx = {
      doc,
      fonts: createFonts(doc, spec.fonts),
      fill: COLORS.body,
      headings: [],
      tables: 0,
      outlineTop: null,
    };

    doc.on("pageAdded", () => doc.fillColor(ctx.fill));
    doc.on("end", () => resolve({ buffer: Buffer.concat(chunks), headings: ctx.headings }));

    try {
      if (!spec.verbatim) {
        titleBlock(ctx, spec);
        metaBand(ctx, spec.meta);
      }
      if (spec.summary) callout(ctx, { title: spec.summaryTitle, text: spec.summary });
      if (spec.toc) tocBlock(ctx, spec.entries, pages);
      spec.sections.forEach((section) => renderSection(ctx, section));
      signatures(ctx, spec.signatures);
      if (spec.endMark && !spec.verbatim) endMark(ctx);
      if (!spec.verbatim) decoratePages(ctx, spec);
      doc.end();
    } catch (error) {
      reject(error);
    }
  });

const generatePDF = async (input = {}, options = {}) => {
  const fonts = options.fonts || {};
  const data = fonts.body ? input : sanitize(input);

  const numbered = data.numberSections !== false;
  const sections = prepareSections(
    data.sections ?? (data.content ? [{ content: data.content }] : []),
    numbered
  );
  const entries = flattenHeadings(sections);
  const toc = data.toc ?? sections.filter((section) => section.heading).length >= 4;

  const meta = data.verbatim ? [] : [
    ["Prepared by", data.author || BRAND],
    ["Date", formatDate(data.date)],
    ...(data.reference ? [["Reference", data.reference]] : []),
    ...(data.version ? [["Version", data.version]] : []),
    ...(Array.isArray(data.meta)
      ? data.meta.map((item) => (Array.isArray(item) ? item : [item.label, item.value])).filter(([label]) => label)
      : []),
  ];

  const spec = {
    title: String(data.title || "Untitled Document"),
    subtitle: data.subtitle ? String(data.subtitle) : "",
    author: String(data.author || BRAND),
    keywords: Array.isArray(data.keywords) ? data.keywords.join(", ") : data.keywords,
    documentType: data.documentType ? String(data.documentType) : "",
    summary: Array.isArray(data.summary) ? data.summary.join("\n\n") : data.summary || "",
    summaryTitle: data.summaryTitle || "Summary",
    footer: data.footer ? String(data.footer) : `Generated by ${BRAND}`,
    verbatim: Boolean(data.verbatim),
    signatures: Array.isArray(data.signatures) ? data.signatures : [],
    endMark: data.endMark !== false,
    fonts,
    meta,
    sections,
    entries,
    toc: Boolean(toc) && entries.length > 0,
  };

  const first = await render(spec);
  if (!spec.toc) return first.buffer;

  const second = await render(spec, first.headings.map((heading) => heading.page));
  return second.buffer;
};

export default generatePDF;
