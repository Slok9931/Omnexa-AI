/**
 * Scorer for the PDF Q&A eval.
 *
 * Answers are checked with plain string matching, not another model, so a run
 * costs nothing beyond the app itself and two runs over the same answers always
 * agree. Each question lists the facts its answer must contain; a `not_found`
 * question passes only when the assistant declines instead of inventing one.
 */

/** Ways a correct refusal starts. Anything else counts as a made-up answer. */
const DECLINES = [
  "couldn't find",
  'could not find',
  "can't find",
  'cannot find',
  'not mentioned',
  'not stated',
  'does not contain',
  "doesn't contain",
  'no information',
  'not in the document',
  'not in the uploaded pdf',
  "isn't in the document",
  'not specified',
  'not provided',
  'no mention',
  'does not specify',
  'does not provide',
  'does not state',
  "doesn't state",
  'does not name',
  'is not mentioned',
];

/**
 * Case, quotes, unicode punctuation, markdown and thousands separators are
 * noise for matching: "4,812 MW" and "4812 megawatts" should compare equal,
 * and a model that writes "transformer T‑3" with a non-breaking hyphen
 * should not be marked wrong.
 */
export const normalize = (value = '') =>
  String(value)
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015]/g, '-')
    .replace(/[\u00a0\u2007\u2009\u202f]/g, ' ')
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[`*_#>]/g, ' ')
    .replace(/(\d),(?=\d{3})/g, '$1')
    .toLowerCase()
    .replace(/\bper cent\b/g, '%')
    .replace(/\bpercent\b/g, '%')
    .replace(/\s+/g, ' ')
    .trim();

/** True when any acceptable spelling of one expected fact appears in the answer. */
export const matchesGroup = (answer, variants = []) => {
  const haystack = normalize(answer);
  return variants.some((variant) => haystack.includes(normalize(variant)));
};

export const declines = (answer = '') => {
  const text = normalize(answer);
  return DECLINES.some((phrase) => text.includes(phrase));
};

/**
 * Scores one answer.
 * @param {{question: object, answer: string, sources?: object[]}} input
 * @returns {{id: string, kind: string, passed: boolean, reason: string, missing: string[], pageHit: boolean|null}}
 */
export const scoreQuestion = ({ question, answer = '', sources = [] }) => {
  const base = { id: question.id, kind: question.kind, question: question.question };
  const pageHit =
    question.kind === 'answerable' && question.page
      ? sources.some((source) => Number(source?.page) === Number(question.page))
      : null;

  if (question.kind === 'not_found') {
    const passed = declines(answer);
    return {
      ...base,
      passed,
      pageHit,
      missing: [],
      reason: passed ? 'declined' : 'answered a question the document does not cover',
    };
  }

  const groups = question.expect ?? [];
  const missing = groups
    .filter((variants) => !matchesGroup(answer, variants))
    .map((variants) => variants.join(' | '));
  return {
    ...base,
    passed: missing.length === 0,
    pageHit,
    missing,
    reason: missing.length ? `missing: ${missing.join('; ')}` : 'all expected facts present',
  };
};

const rate = (passed, total) => (total ? Math.round((passed / total) * 1000) / 1000 : 0);

/**
 * Totals for a finished run.
 * @param {object[]} results output of scoreQuestion, in question order
 */
export const summarize = (results = []) => {
  const answerable = results.filter((result) => result.kind === 'answerable');
  const notFound = results.filter((result) => result.kind === 'not_found');
  const passed = results.filter((result) => result.passed);
  const pageChecks = answerable.filter((result) => result.pageHit !== null);
  const pageHits = pageChecks.filter((result) => result.pageHit);
  const answered = results.filter((result) => !result.requestError);

  return {
    total: results.length,
    passed: passed.length,
    accuracy: rate(passed.length, results.length),
    /** Accuracy over the questions the app actually answered, with request failures excluded. */
    answeredAccuracy: rate(
      answered.filter((result) => result.passed).length,
      answered.length,
    ),
    requestErrors: results.length - answered.length,
    answerable: {
      total: answerable.length,
      passed: answerable.filter((result) => result.passed).length,
      accuracy: rate(answerable.filter((r) => r.passed).length, answerable.length),
    },
    notFound: {
      total: notFound.length,
      passed: notFound.filter((result) => result.passed).length,
      accuracy: rate(notFound.filter((r) => r.passed).length, notFound.length),
    },
    /** Whether the retrieved excerpts included the page the fact lives on. Not a citation check. */
    pageHit: { total: pageChecks.length, hits: pageHits.length, rate: rate(pageHits.length, pageChecks.length) },
    failures: results
      .filter((result) => !result.passed)
      .map((result) => ({ id: result.id, reason: result.reason })),
  };
};
