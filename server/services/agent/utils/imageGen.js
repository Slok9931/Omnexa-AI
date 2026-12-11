import axios from 'axios';
import { AppError } from '../../../shared/errors.js';

let generator;

/** Test seam: replace the real image service. Pass null to restore. */
export const setImageGenerator = (fn) => {
  generator = fn ?? undefined;
};

const MAX_PROMPT_CHARS = 900;

/**
 * Generates one image and returns its bytes. Shared by the image agent and by
 * the PDF / PPT agents, which create illustrations for their documents.
 */
export const generateImageBuffer = async (prompt, { signal } = {}) => {
  const text = String(prompt).trim().slice(0, MAX_PROMPT_CHARS);
  if (generator) return generator(text, { signal });
  try {
    const { data } = await axios.get(
      `https://image.pollinations.ai/prompt/${encodeURIComponent(text)}`,
      { responseType: 'arraybuffer', timeout: 90_000, signal },
    );
    return Buffer.from(data);
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new AppError(502, 'The image service is busy right now. Please try again in a moment.', {
      code: 'IMAGE_SERVICE_FAILED',
      cause: error,
    });
  }
};
