import pptxgen from "pptxgenjs";
import { CHART_COLORS, normalizeChart } from "./charts.js";
import { detectImageType, imageSize } from "./visuals.js";

const BRAND = "Omnexa AI";
const COLORS = { dark: "1E1B4B", ink: "111827", body: "334155", muted: "94A3B8", accent: "4F46E5", highlight: "F59E0B", paper: "F8FAFC", rule: "E2E8F0", white: "FFFFFF" };
const MAX_POINTS = 6;
// With a chart on the slide there is less room for text.
const MAX_POINTS_WITH_CHART = 4;

export const generatePPT = async (data) => {
    const ppt = new pptxgen();
    ppt.layout = "LAYOUT_WIDE";
    ppt.author = "Omnexa AI";
    ppt.title = data.title || "Generated Presentation";
    ppt.subject = data.title || "Generated Presentation";
    ppt.company = "Omnexa AI";
    ppt.lang = "en-US";
    ppt.theme = {
        headFontFace: "Aptos",
        bodyFontFace: "Aptos",
        lang: "en-US",
    }
    addCover(ppt, data)
    data?.slides?.forEach((slide, index) => {
        addContentSlide(ppt, slide, index + 1, data.slides.length);
    });
    addThankYou(ppt);
    return ppt;
}

// Dark background with overlapping circles, shared by the first and last slides.
const addDarkSlide = (ppt) => {
    const slide = ppt.addSlide();
    slide.background = { color: COLORS.dark };
    slide.addShape("ellipse", { x: 9.3, y: -1.4, w: 5.4, h: 5.4, fill: { color: COLORS.accent, transparency: 45 } });
    slide.addShape("ellipse", { x: 10.4, y: 2.6, w: 2.6, h: 2.6, fill: { color: COLORS.highlight, transparency: 15 } });
    slide.addText(BRAND.toUpperCase(), { x: 0.8, y: 0.55, w: 4, h: 0.4, margin: 0, fontSize: 12, bold: true, charSpacing: 4, color: COLORS.muted });
    return slide;
}

const addCover = (ppt, data) => {
    const slide = addDarkSlide(ppt);
    slide.addText(data.title || "Generated Presentation", {
        x: 0.8, y: 1.6, w: 8.6, h: 2.8, margin: 0, fontSize: 48, bold: true, color: COLORS.white, valign: "bottom", fit: "shrink",
    });
    slide.addShape("rect", { x: 0.8, y: 4.7, w: 1.4, h: 0.09, fill: { color: COLORS.highlight } });
    if (data.subtitle) {
        slide.addText(data.subtitle, { x: 0.8, y: 5.05, w: 8.6, h: 0.9, margin: 0, fontSize: 20, color: COLORS.muted, valign: "top", fit: "shrink" });
    }
}

// Up to 3 points sit side by side; 4 to 6 form a grid.
const getCards = (count) => {
    const columns = count <= 3 ? count : count === 4 ? 2 : 3;
    const rows = Math.ceil(count / columns);
    const gap = 0.3;
    const w = (11.73 - gap * (columns - 1)) / columns;
    const h = (4.4 - gap * (rows - 1)) / rows;
    return Array.from({ length: count }, (_, i) => ({
        x: 0.8 + (i % columns) * (w + gap),
        y: 2.2 + Math.floor(i / columns) * (h + gap),
        w,
        h,
    }));
}

// Number formats for axis and data labels, e.g. 45 -> 45%, 1200 -> $1,200.
const formatCodeFor = (unit) => {
    if (unit === "%") return '0.##"%"';
    if (["$", "€", "£"].includes(unit)) return `"${unit}"#,##0.##`;
    return "#,##0.##";
}

// A native PowerPoint chart (editable in PowerPoint, sharp at any size).
const addChart = (ppt, slide, chart, box) => {
    const isPie = chart.type === "pie" || chart.type === "doughnut";
    const hasCaption = Boolean(chart.caption);
    const area = { ...box, h: hasCaption ? box.h - 0.35 : box.h };
    const format = formatCodeFor(chart.unit);
    const colors = CHART_COLORS.map((color) => color.replace("#", ""));
    const data = chart.series.map((series) => ({ name: series.name, labels: chart.labels, values: series.values }));
    const type = { bar: ppt.charts.BAR, line: ppt.charts.LINE, pie: ppt.charts.PIE, doughnut: ppt.charts.DOUGHNUT }[chart.type];

    slide.addShape("rect", { ...box, fill: { color: COLORS.white }, line: { color: COLORS.rule, width: 1 } });
    slide.addChart(type, data, {
        x: area.x + 0.1, y: area.y + 0.1, w: area.w - 0.2, h: area.h - 0.2,
        chartColors: isPie ? colors.slice(0, chart.labels.length) : colors.slice(0, chart.series.length),
        showTitle: Boolean(chart.title), title: chart.title, titleFontSize: 14, titleColor: COLORS.ink, titleBold: true,
        showLegend: isPie || chart.series.length > 1, legendPos: isPie ? "r" : "b", legendFontSize: 11, legendColor: COLORS.body,
        catAxisLabelFontSize: 11, catAxisLabelColor: COLORS.body,
        valAxisLabelFontSize: 11, valAxisLabelColor: COLORS.body, valAxisLabelFormatCode: format,
        valGridLine: { color: COLORS.rule, size: 0.5 }, catGridLine: { style: "none" },
        // Value labels only where they stay legible: single series, or a handful of grouped bars.
        showValue: !isPie && (chart.series.length === 1 ? chart.labels.length <= 14 : chart.type === "bar" && chart.labels.length * chart.series.length <= 6),
        dataLabelFormatCode: format, dataLabelFontSize: 10, dataLabelColor: COLORS.body,
        ...(chart.type === "bar" && { barGapWidthPct: 60 }),
        ...(chart.type === "line" && { lineSize: 3, lineDataSymbolSize: 8, dataLabelPosition: "t" }),
        // Slices show their share: the raw value when the unit is already %, otherwise a percentage.
        ...(isPie && { showPercent: chart.unit !== "%", showValue: chart.unit === "%", dataLabelFormatCode: chart.unit === "%" ? format : "0%", dataLabelColor: COLORS.white, dataLabelFontSize: 12, dataLabelPosition: chart.type === "pie" ? "inEnd" : undefined }),
        ...(chart.type === "doughnut" && { holeSize: 55 }),
    });
    if (hasCaption) {
        slide.addText(chart.caption, { x: box.x + 0.15, y: box.y + box.h - 0.38, w: box.w - 0.3, h: 0.3, margin: 0, fontSize: 10, italic: true, color: COLORS.muted });
    }
}

// A picture (diagram or illustration), fitted inside the box without distortion.
const addPicture = (slide, picture, box) => {
    const type = detectImageType(picture.buffer);
    const size = imageSize(picture.buffer);
    if (!type || !size) return;
    const hasCaption = Boolean(picture.caption);
    const inner = { x: box.x + 0.15, y: box.y + 0.15, w: box.w - 0.3, h: box.h - 0.3 - (hasCaption ? 0.35 : 0) };
    const scale = Math.min(inner.w / size.width, inner.h / size.height);
    const w = size.width * scale;
    const h = size.height * scale;

    slide.addShape("rect", { ...box, fill: { color: COLORS.white }, line: { color: COLORS.rule, width: 1 } });
    slide.addImage({
        data: `image/${type};base64,${picture.buffer.toString("base64")}`,
        x: inner.x + (inner.w - w) / 2, y: inner.y + (inner.h - h) / 2, w, h,
    });
    if (hasCaption) {
        slide.addText(picture.caption, { x: box.x + 0.15, y: box.y + box.h - 0.42, w: box.w - 0.3, h: 0.3, margin: 0, fontSize: 10, italic: true, color: COLORS.muted, align: "center" });
    }
}

const addContentSlide = (ppt, spec, number, total) => {
    const { title, points } = spec;
    const items = [points].flat().filter(Boolean).map(String);
    // A chart the model got wrong is dropped; the slide still shows its points.
    const chart = normalizeChart(spec.chart);
    // A picture only shows when the slide has no chart; the first usable image wins.
    const picture = chart ? null : (spec.images || []).find((item) => item?.buffer && detectImageType(item.buffer));

    for (let start = 0, first = true; first || start < items.length; first = false) {
        const withChart = Boolean(chart || picture) && first;
        const slide = ppt.addSlide();
        slide.background = { color: COLORS.paper };
        const heading = title || "Overview";

        slide.addText(String(number).padStart(2, "0"), { x: 0.8, y: 0.45, w: 1, h: 0.35, margin: 0, fontSize: 14, bold: true, color: COLORS.accent });
        slide.addText(start ? `${heading} (continued)` : heading, {
            x: 0.8, y: 0.85, w: 11.73, h: 0.9, margin: 0, fontSize: 32, bold: true, color: COLORS.ink, fit: "shrink",
        });

        const chunk = items.slice(start, start + (withChart ? MAX_POINTS_WITH_CHART : MAX_POINTS));
        start += chunk.length || 1;

        if (withChart && chunk.length) {
            // Key points stacked on the left, chart on the right.
            const gap = 0.2;
            const h = (4.4 - gap * (chunk.length - 1)) / chunk.length;
            chunk.forEach((text, i) => {
                const card = { x: 0.8, y: 2.2 + i * (h + gap), w: 4.3, h };
                slide.addShape("rect", { ...card, fill: { color: COLORS.white }, line: { color: COLORS.rule, width: 1 } });
                slide.addShape("rect", { x: card.x, y: card.y, w: 0.09, h: card.h, fill: { color: i % 2 ? COLORS.highlight : COLORS.accent } });
                slide.addText(text, { x: card.x + 0.25, y: card.y + 0.1, w: card.w - 0.4, h: card.h - 0.2, fontSize: 16, color: COLORS.body, align: "left", valign: "middle", fit: "shrink" });
            });
            if (chart) addChart(ppt, slide, chart, { x: 5.4, y: 2.2, w: 7.13, h: 4.4 });
            else addPicture(slide, picture, { x: 5.4, y: 2.2, w: 7.13, h: 4.4 });
        } else if (withChart) {
            if (chart) addChart(ppt, slide, chart, { x: 0.8, y: 2.2, w: 11.73, h: 4.4 });
            else addPicture(slide, picture, { x: 0.8, y: 2.2, w: 11.73, h: 4.4 });
        } else {
            getCards(chunk.length).forEach((card, i) => {
                slide.addShape("rect", { ...card, fill: { color: COLORS.white }, line: { color: COLORS.rule, width: 1 } });
                slide.addShape("rect", { x: card.x, y: card.y, w: card.w, h: 0.09, fill: { color: i % 2 ? COLORS.highlight : COLORS.accent } });
                slide.addText(chunk[i], {
                    x: card.x + 0.2, y: card.y + 0.25, w: card.w - 0.4, h: card.h - 0.4,
                    fontSize: chunk.length <= 3 ? 22 : 18, color: COLORS.body, align: "left", valign: "middle", fit: "shrink",
                });
            });
        }

        slide.addText(BRAND, { x: 0.8, y: 6.9, w: 3, h: 0.3, margin: 0, fontSize: 10, color: COLORS.muted });
        slide.addText(`${number} / ${total}`, { x: 10.43, y: 6.9, w: 2.1, h: 0.3, margin: 0, fontSize: 10, color: COLORS.muted, align: "right" });
    }
}

const addThankYou = (ppt) => {
    const slide = addDarkSlide(ppt);
    slide.addText("Thank you", { x: 0.8, y: 2.4, w: 8.6, h: 1.4, margin: 0, fontSize: 60, bold: true, color: COLORS.white });
    slide.addShape("rect", { x: 0.8, y: 4.1, w: 1.4, h: 0.09, fill: { color: COLORS.highlight } });
    slide.addText("Questions and discussion", { x: 0.8, y: 4.45, w: 8.6, h: 0.6, margin: 0, fontSize: 20, color: COLORS.muted });
}