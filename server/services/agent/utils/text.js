import { AppError } from '../../../shared/errors.js';

/** LangChain message content is a string or an array of parts; normalise to text. */
export const contentToText = (content) =>
  Array.isArray(content)
    ? content.map((part) => (typeof part === 'string' ? part : (part?.text ?? ''))).join('')
    : (content ?? '');

/**
 * Pulls the first JSON object out of an LLM reply (tolerating Markdown fences
 * and chatter around it) and parses it. Replaces three hand-rolled copies.
 *
 * @param {unknown} content raw model content
 * @param {string}  what    human label used in the error ("presentation", "project"...)
 */
export const extractJson = (content, what = 'response') => {
  const text = contentToText(content);
  if (typeof text !== 'string' || !text.trim()) {
    throw new AppError(502, `The model returned no ${what}. Please try again.`, {
      code: 'EMPTY_MODEL_OUTPUT',
    });
  }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) {
    throw new AppError(502, `The model did not return a valid ${what}. Please try again.`, {
      code: 'INVALID_MODEL_OUTPUT',
    });
  }
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch (error) {
    throw new AppError(502, `The model returned a malformed ${what}. Please try again.`, {
      code: 'INVALID_MODEL_OUTPUT',
      cause: error,
    });
  }
};

/** Wraps text in a Markdown fence long enough that the text cannot close it early. */
export const fence = (text, language = '') => {
  const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const marks = '`'.repeat(Math.max(3, longestRun + 1));
  return `${marks}${language}\n${text}\n${marks}`;
};

export const truncate = (text, max) => (text.length > max ? `${text.slice(0, max)}…` : text);
