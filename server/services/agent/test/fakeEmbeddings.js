import { createHash } from 'node:crypto';

const DIMENSIONS = 128;

/**
 * Deterministic bag-of-words embeddings: each word hashes into a bucket, so
 * texts that share words end up close together. Enough to test retrieval
 * logic without calling a real embedding API.
 */
const embed = (text) => {
  const vector = new Array(DIMENSIONS).fill(0);
  for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    vector[createHash('md5').update(word).digest().readUInt16BE(0) % DIMENSIONS] += 1;
  }
  const norm = Math.hypot(...vector) || 1;
  return vector.map((value) => value / norm);
};

export const fakeEmbeddings = {
  embedDocuments: async (texts) => texts.map(embed),
  embedQuery: async (text) => embed(text),
};
