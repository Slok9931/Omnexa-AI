import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertPdfBuffer, chunkPages, extractPdfPages, normalizeWhitespace } from '../rag/pdf.js';
import { makePdf } from './pdfFixtures.js';

test('extracts text page by page with real page numbers', async () => {
  const buffer = await makePdf([
    'Revenue grew 24 percent in Q3 across all regions.',
    'Hiring plan: twelve engineers join in Q4.',
    'Risks include currency exposure.',
  ]);
  const { pages, totalPages } = await extractPdfPages(buffer);
  assert.equal(totalPages, 3);
  assert.deepEqual(
    pages.map((p) => p.page),
    [1, 2, 3],
  );
  assert.match(pages[1].text, /twelve engineers/);
});

test('rejects files that are not PDFs by their bytes, whatever they are called', async () => {
  for (const bad of [
    Buffer.from('MZ\x90\x00 this is an exe'),
    Buffer.from('plain text file, long enough to pass length'),
    Buffer.alloc(0),
  ]) {
    assert.throws(
      () => assertPdfBuffer(bad),
      (e) => e.status === 400 && e.code === 'INVALID_PDF',
    );
  }
});

test('a PDF-looking but corrupt file is a clean 422', async () => {
  await assert.rejects(
    extractPdfPages(Buffer.from('%PDF-1.4 this is not really a pdf document at all')),
    (e) => e.status === 422 && e.code === 'INVALID_PDF',
  );
});

test('a scanned-style PDF with no text layer explains itself', async () => {
  const buffer = await makePdf(['', '']);
  await assert.rejects(
    extractPdfPages(buffer),
    (e) => e.status === 422 && e.code === 'PDF_NO_TEXT' && /scanned/i.test(e.message),
  );
});

test('enforces the page limit', async () => {
  const buffer = await makePdf(
    Array.from({ length: 4 }, (_, i) => `Page ${i + 1} has enough words to count as real content.`),
  );
  await assert.rejects(
    extractPdfPages(buffer, { maxPages: 3 }),
    (e) => e.status === 413 && e.code === 'PDF_TOO_LONG',
  );
  assert.equal((await extractPdfPages(buffer, { maxPages: 4 })).totalPages, 4);
});

test('normalizeWhitespace tidies PDF extraction noise but keeps paragraphs', () => {
  assert.equal(normalizeWhitespace('a  \t b\r\n\r\n\r\n\r\nc \n d'), 'a b\n\nc\nd');
});

test('chunks keep their page number, order and overlap', async () => {
  const long = Array.from(
    { length: 60 },
    (_, i) => `Sentence number ${i} talks about topic ${i % 7}.`,
  ).join(' ');
  const chunks = await chunkPages([
    { page: 1, text: 'Short first page with a few meaningful words in it.' },
    { page: 2, text: long },
  ]);
  assert.equal(chunks[0].metadata.page, 1);
  assert.ok(chunks.filter((c) => c.metadata.page === 2).length >= 3, 'a long page is split');
  assert.deepEqual(
    chunks.map((c) => c.metadata.chunkIndex),
    chunks.map((_, i) => i),
    'chunkIndex is sequential across pages',
  );
  assert.ok(chunks.every((c) => c.pageContent.length <= 1000));
  const [a, b] = chunks.filter((c) => c.metadata.page === 2);
  const tail = a.pageContent.slice(-40);
  assert.ok(
    b.pageContent.includes(tail.split(' ').slice(-3).join(' ')),
    'neighbouring chunks overlap',
  );
});

test('chunking drops fragments too small to be useful', async () => {
  await assert.rejects(chunkPages([{ page: 1, text: 'tiny' }]), (e) => e.code === 'PDF_NO_TEXT');
});
