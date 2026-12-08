import PDFDocument from "pdfkit";

// Built-in PDF fonts cover Latin text only. Set PDF_FONT_PATH to a .ttf for other scripts.
export const buildPdf = ({ title, sections }) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 56 });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const font = process.env.PDF_FONT_PATH;
    const regular = font || "Helvetica";
    const bold = font || "Helvetica-Bold";

    doc.font(bold).fontSize(24).fillColor("#312e81").text(title);
    for (const { heading, paragraphs = [], bullets = [] } of sections) {
      doc.moveDown().font(bold).fontSize(15).fillColor("#312e81").text(heading || "");
      doc.moveDown(0.4).font(regular).fontSize(11).fillColor("#1f2937");
      paragraphs.forEach((p) => doc.text(p, { lineGap: 3 }).moveDown(0.5));
      if (bullets.length) doc.list(bullets, { bulletRadius: 2, textIndent: 12, lineGap: 3 });
    }
    doc.end();
  });
