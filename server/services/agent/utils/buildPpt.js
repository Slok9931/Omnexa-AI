import PptxGenJS from "pptxgenjs";

const INK = "1E1B4B";

export const buildPpt = async ({ title, sections }) => {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";

  const cover = pptx.addSlide();
  cover.background = { color: INK };
  cover.addText(title, { x: 0.8, y: 2.2, w: 11.7, h: 2.4, fontSize: 40, bold: true, color: "FFFFFF", fit: "shrink" });

  for (const { heading, paragraphs = [], bullets = [] } of sections) {
    const slide = pptx.addSlide();
    slide.addText(heading || title, { x: 0.8, y: 0.4, w: 11.7, h: 1, fontSize: 28, bold: true, color: INK, fit: "shrink" });
    const points = bullets.length ? bullets : paragraphs;
    slide.addText(points.map((text) => ({ text, options: { bullet: true, breakLine: true } })),
      { x: 0.8, y: 1.7, w: 11.7, h: 5.2, fontSize: 20, color: "1F2937", valign: "top", paraSpaceAfter: 12, fit: "shrink" });
  }
  return pptx.write({ outputType: "nodebuffer" });
};
