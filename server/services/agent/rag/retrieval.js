const TOP_K = 6;
/** Chunks sent to the model for whole-document questions (~12k characters). */
const BROAD_CHUNK_BUDGET = 12;

/** "Summarise this", "what is the document about", "key points": similarity search cannot answer these. */
const BROAD_QUESTION =
  /\b(summari[sz]e|summary|overview|outline|tl;?dr|key (?:points|takeaways|findings)|main (?:points|ideas|topics)|highlights|what(?:'s| is| are) (?:this|the|these) (?:pdf|document|file|paper|report)s?(?: about)?|about (?:this|the) (?:pdf|document|file|paper|report))\b/i;

export const isBroadQuestion = (question = '') => BROAD_QUESTION.test(question);

/** `n` indices spread evenly over `[0, count)`, always including first and last. */
export const evenlySpacedIndices = (count, n) => {
  if (count <= 0 || n <= 0) return [];
  if (n >= count) return Array.from({ length: count }, (_, i) => i);
  if (n === 1) return [0];
  return [...new Set(Array.from({ length: n }, (_, i) => Math.round((i * (count - 1)) / (n - 1))))];
};

/**
 * Groups chunks by (document, page) so each page is one numbered excerpt the
 * model can cite as [n] and the UI can show as one source chip.
 */
export const groupExcerpts = (chunks) => {
  const groups = new Map();
  for (const chunk of chunks) {
    const key = `${chunk.documentId}:${chunk.page}`;
    if (!groups.has(key)) {
      groups.set(key, {
        filename: chunk.filename,
        page: chunk.page,
        documentId: chunk.documentId,
        texts: [],
      });
    }
    groups.get(key).texts.push(chunk.text);
  }
  return [...groups.values()].map((group, index) => ({
    n: index + 1,
    filename: group.filename,
    page: group.page,
    documentId: group.documentId,
    text: group.texts.join('\n…\n'),
  }));
};

const readingOrder = (a, b) =>
  a.documentId === b.documentId
    ? a.chunkIndex - b.chunkIndex
    : String(a.documentId).localeCompare(String(b.documentId));

/**
 * Picks the PDF passages to show the model.
 *
 *   broad question -> evenly spaced chunks from every document (all of a short one)
 *   otherwise      -> the top-k most similar chunks to `query`
 *
 * @param {object} options
 * @param {object} options.store     document store
 * @param {string} options.query     standalone search query (follow-ups already rewritten)
 * @param {string} options.question  the user's own words, used to detect broad questions
 */
export const retrieveExcerpts = async ({
  store,
  userId,
  conversationId,
  query,
  question = query,
}) => {
  let chunks;

  if (isBroadQuestion(question)) {
    const documents = await store.list({ userId, conversationId });
    const perDocument = Math.max(2, Math.floor(BROAD_CHUNK_BUDGET / Math.max(documents.length, 1)));
    const lists = await Promise.all(
      documents.map((document) =>
        store.chunks({
          userId,
          conversationId,
          documentId: document.id,
          indices: evenlySpacedIndices(document.chunks, perDocument),
        }),
      ),
    );
    chunks = lists.flat();
  } else {
    chunks = (await store.search({ userId, conversationId, query, k: TOP_K })).sort(readingOrder);
  }
  return groupExcerpts(chunks);
};
