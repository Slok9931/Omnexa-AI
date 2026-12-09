import PDFDocument from 'pdfkit';

/** Builds a real PDF in memory: one entry per page; an empty string makes a page with no text. */
export const makePdf = (pages) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument();
    const parts = [];
    doc.on('data', (part) => parts.push(part));
    doc.on('end', () => resolve(Buffer.concat(parts)));
    doc.on('error', reject);
    pages.forEach((text, index) => {
      if (index > 0) doc.addPage();
      if (text) doc.fontSize(12).text(text);
    });
    doc.end();
  });
