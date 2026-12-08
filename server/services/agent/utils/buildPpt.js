import pptxgen from "pptxgenjs";

const COLORS = {
  background: "101923",
  surface: "172431",
  accent: "56B6A9",
  text: "F4F7FA",
  muted: "B3C0CC",
};

export const buildPpt = async (outline) => {
  const presentation = new pptxgen();
  presentation.layout = "LAYOUT_WIDE";
  presentation.author = "Omnexa AI";
  presentation.subject = outline.title;
  presentation.title = outline.title;
  presentation.theme = {
    headFontFace: "Aptos Display",
    bodyFontFace: "Aptos",
    lang: "en-US",
  };

  const titleSlide = presentation.addSlide();
  titleSlide.background = { color: COLORS.background };
  titleSlide.addShape(presentation.ShapeType.rect, {
    x: 0.75,
    y: 1.15,
    w: 0.12,
    h: 4.95,
    line: { color: COLORS.accent, transparency: 100 },
    fill: { color: COLORS.accent },
  });
  titleSlide.addText(outline.title, {
    x: 1.2,
    y: 1.75,
    w: 10.8,
    h: 2.2,
    fontFace: "Aptos Display",
    fontSize: 34,
    bold: true,
    color: COLORS.text,
    breakLine: false,
    fit: "shrink",
    margin: 0,
  });
  if (outline.subtitle) {
    titleSlide.addText(outline.subtitle, {
      x: 1.22,
      y: 4.15,
      w: 10.4,
      h: 0.85,
      fontFace: "Aptos",
      fontSize: 18,
      color: COLORS.muted,
      fit: "shrink",
      margin: 0,
    });
  }
  titleSlide.addText("OMNEXA AI", {
    x: 1.22,
    y: 6.35,
    w: 3,
    h: 0.3,
    fontFace: "Aptos",
    fontSize: 10,
    bold: true,
    charSpacing: 1.5,
    color: COLORS.accent,
    margin: 0,
  });

  outline.sections.forEach((section, index) => {
    const slide = presentation.addSlide();
    slide.background = { color: COLORS.background };
    slide.addShape(presentation.ShapeType.rect, {
      x: 0,
      y: 0,
      w: 13.333,
      h: 0.12,
      line: { color: COLORS.accent, transparency: 100 },
      fill: { color: COLORS.accent },
    });
    slide.addText(section.heading, {
      x: 0.8,
      y: 0.65,
      w: 11.7,
      h: 0.85,
      fontFace: "Aptos Display",
      fontSize: 27,
      bold: true,
      color: COLORS.text,
      fit: "shrink",
      margin: 0,
    });
    slide.addShape(presentation.ShapeType.rect, {
      x: 0.8,
      y: 1.65,
      w: 11.7,
      h: 4.9,
      rectRadius: 0.08,
      line: { color: COLORS.surface, transparency: 100 },
      fill: { color: COLORS.surface },
    });

    const bullets = section.bullets.length ? section.bullets : [section.content || ""];
    bullets.filter(Boolean).slice(0, 6).forEach((bullet, bulletIndex) => {
      slide.addText(String(bullet), {
        x: 1.15,
        y: 1.95 + bulletIndex * 0.72,
        w: 10.95,
        h: 0.58,
        fontFace: "Aptos",
        fontSize: 18,
        color: COLORS.text,
        bullet: { indent: 18 },
        hanging: 4,
        valign: "mid",
        fit: "shrink",
        margin: 0.03,
      });
    });
    slide.addText(`${String(index + 1).padStart(2, "0")} / ${String(outline.sections.length).padStart(2, "0")}`, {
      x: 10.8,
      y: 7.05,
      w: 1.7,
      h: 0.25,
      align: "right",
      fontFace: "Aptos",
      fontSize: 9,
      color: COLORS.muted,
      margin: 0,
    });
  });

  return presentation.write({ outputType: "nodebuffer" });
};