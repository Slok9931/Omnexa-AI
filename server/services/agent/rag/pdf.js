import { PDFParse } from 'pdf-parse';
import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';
import { AppError, badRequest } from '../../../shared/errors.js';

export const CHUNK_SIZE = 1000;
export const CHUNK_OVERLAP = 200;
const MIN_CHUNK_CHARS = 30;
const MAX_CHUNKS = 3000;
/** Fewer characters than this across the whole file means it is almost certainly scanned images. */
const MIN_TOTAL_CHARS = 40;

const PDF_MAGIC = '%PDF-';

/** Checks the file's own bytes: the client-supplied MIME type and name are not trustworthy. */
export const assertPdfBuffer = (buffer) => {
  if (
    !Buffer.isBuffer(buffer) ||
    buffer.length < 16 ||
    buffer.subarray(0, 1024).toString('latin1').indexOf(PDF_MAGIC) === -1
  ) {
    throw badRequest('That file is not a valid PDF.', { code: 'INVALID_PDF' });
  }
};

/**
 * Extracts text page by page so chunks can cite the page they came from.
 * @returns {Promise<{ pages: {page: number, text: string}[], totalPages: number }>}
 */
export const extractPdfPages = async (buffer, { maxPages = 300 } = {}) => {
  assertPdfBuffer(buffer);

  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText();
    if (result.total > maxPages) {
      throw new AppError(413, `This PDF has ${result.total} pages; the limit is ${maxPages}.`, {
        code: 'PDF_TOO_LONG',
      });
    }
    const pages = result.pages
      .map(({ num, text }) => ({ page: num, text: normalizeWhitespace(text) }))
      .filter(({ text }) => text.length > 0);

    if (pages.reduce((sum, { text }) => sum + text.length, 0) < MIN_TOTAL_CHARS) {
      throw new AppError(
        422,
        'No text could be read from this PDF. It looks like a scanned document (images of text), which is not supported yet.',
        { code: 'PDF_NO_TEXT' },
      );
    }
    return { pages, totalPages: result.total };
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error?.name === 'PasswordException') {
      throw new AppError(422, 'This PDF is password protected.', { code: 'PDF_ENCRYPTED' });
    }
    throw new AppError(422, 'This PDF could not be read. It may be corrupted.', {
      code: 'INVALID_PDF',
      cause: error,
    });
  } finally {
    await parser.destroy().catch(() => {});
  }
};

/** Collapses the ragged whitespace PDF extraction produces, keeping paragraph breaks. */
export const normalizeWhitespace = (text = '') =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/**
 * Splits each page separately (so the page number is exact) into overlapping
 * chunks. Returns plain `{ pageContent, metadata }` documents.
 */
export const chunkPages = async (
  pages,
  { chunkSize = CHUNK_SIZE, chunkOverlap = CHUNK_OVERLAP } = {},
) => {
  const splitter = new RecursiveCharacterTextSplitter({ chunkSize, chunkOverlap });
  const chunks = [];

  for (const { page, text } of pages) {
    const pieces = await splitter.splitText(text);
    for (const piece of pieces) {
      if (piece.trim().length >= MIN_CHUNK_CHARS)
        chunks.push({ pageContent: piece.trim(), metadata: { page } });
    }
  }

  if (chunks.length === 0) {
    throw new AppError(422, 'No usable text was found in this PDF.', { code: 'PDF_NO_TEXT' });
  }
  if (chunks.length > MAX_CHUNKS) {
    throw new AppError(413, 'This PDF is too large to index. Try a shorter document.', {
      code: 'PDF_TOO_LARGE',
    });
  }
  return chunks.map((chunk, index) => ({
    ...chunk,
    metadata: { ...chunk.metadata, chunkIndex: index },
  }));
};
