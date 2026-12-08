import pptxgen from "pptxgenjs";

const BRAND = "Omnexa AI";
const COLORS = { dark: "1E1B4B", ink: "111827", body: "334155", muted: "94A3B8", accent: "4F46E5", highlight: "F59E0B", paper: "F8FAFC", rule: "E2E8F0", white: "FFFFFF" };
const MAX_POINTS = 6;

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
        addContentSlide(ppt, slide.title, slide.points, index + 1, data.slides.length);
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

const addContentSlide = (ppt, title, points, number, total) => {
    const items = [points].flat().filter(Boolean).map(String);

    for (let start = 0; start === 0 || start < items.length; start += MAX_POINTS) {
        const slide = ppt.addSlide();
        slide.background = { color: COLORS.paper };
        const heading = title || "Overview";

        slide.addText(String(number).padStart(2, "0"), { x: 0.8, y: 0.45, w: 1, h: 0.35, margin: 0, fontSize: 14, bold: true, color: COLORS.accent });
        slide.addText(start ? `${heading} (continued)` : heading, {
            x: 0.8, y: 0.85, w: 11.73, h: 0.9, margin: 0, fontSize: 32, bold: true, color: COLORS.ink, fit: "shrink",
        });

        const chunk = items.slice(start, start + MAX_POINTS);
        getCards(chunk.length).forEach((card, i) => {
            slide.addShape("rect", { ...card, fill: { color: COLORS.white }, line: { color: COLORS.rule, width: 1 } });
            slide.addShape("rect", { x: card.x, y: card.y, w: card.w, h: 0.09, fill: { color: i % 2 ? COLORS.highlight : COLORS.accent } });
            slide.addText(chunk[i], {
                x: card.x + 0.2, y: card.y + 0.25, w: card.w - 0.4, h: card.h - 0.4,
                fontSize: chunk.length <= 3 ? 22 : 18, color: COLORS.body, align: "left", valign: "middle", fit: "shrink",
            });
        });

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