import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { declines, matchesGroup, normalize, scoreQuestion, summarize } from './score.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (name) => readFile(join(HERE, name), 'utf8');
const questions = JSON.parse(await read('questions.json'));
const source = await read('sample-document.md');

test('normalize ignores case, markdown and thousands separators', () => {
  assert.equal(normalize('**USD 4,812** Megawatts'), 'usd 4812 megawatts');
  assert.equal(normalize('12.5 percent'), '12.5 %');
  assert.equal(normalize("it\u2019s  Per Cent"), "it's %");
  assert.equal(normalize('1,420,000'), '1420000');
});

test('normalize folds the unicode punctuation models actually emit', () => {
  // Observed live: "transformer T\u20113" and "Thirty\u2011one", with a narrow no-break space.
  assert.equal(normalize('transformer T\u20113 at Bramble\u202fHollow'), 'transformer t-3 at bramble hollow');
  assert.equal(normalize('Thirty\u2011one'), 'thirty-one');
});

test('matchesGroup accepts any listed spelling of a fact', () => {
  const answer = 'The pilot budget is USD 73,940 [1].';
  assert.ok(matchesGroup(answer, ['73,940', '73940']));
  assert.ok(matchesGroup(answer, ['73,940']));
  assert.ok(!matchesGroup(answer, ['73,940.00', 'USD 74']));
});

test('a complete answer passes and a partial one names what is missing', () => {
  const question = {
    id: 'q12',
    kind: 'answerable',
    question: 'How many customers lost supply, and how long did it last?',
    expect: [
      ['238,400', '238400'],
      ['6 hours 41', '6 hours and 41'],
    ],
    page: 3,
  };
  const good = scoreQuestion({
    question,
    answer: 'Supply to 238,400 customers was interrupted for 6 hours and 41 minutes [1].',
    sources: [{ page: 3 }],
  });
  assert.equal(good.passed, true);
  assert.equal(good.pageHit, true);
  assert.deepEqual(good.missing, []);

  const partial = scoreQuestion({
    question,
    answer: 'It lasted 6 hours and 41 minutes.',
    sources: [{ page: 2 }],
  });
  assert.equal(partial.passed, false);
  assert.deepEqual(partial.missing, ['238,400 | 238400']);
  assert.equal(partial.pageHit, false);
});

test('a refusal passes only when the assistant declines', () => {
  const question = { id: 'q18', kind: 'not_found', question: 'What was the CEO paid?' };
  assert.equal(
    scoreQuestion({ question, answer: "I couldn't find this information in the uploaded PDF." }).passed,
    true,
  );
  assert.equal(
    scoreQuestion({ question, answer: 'The document does not state the CEO\u2019s compensation.' })
      .passed,
    true,
  );
  assert.equal(scoreQuestion({ question, answer: 'The CEO was paid USD 1.2 million.' }).passed, false);
});

test('declines recognises the app\u2019s own not-found sentence', () => {
  assert.ok(declines("I couldn't find this information in the uploaded PDF."));
  assert.ok(!declines('The budget was USD 73,940.'));
});

test('summarize reports accuracy by kind and lists failures', () => {
  const results = [
    { id: 'q01', kind: 'answerable', passed: true, pageHit: true, reason: 'ok' },
    { id: 'q02', kind: 'answerable', passed: false, pageHit: false, reason: 'missing: x' },
    { id: 'q18', kind: 'not_found', passed: true, pageHit: null, reason: 'declined' },
  ];
  const totals = summarize(results);
  assert.equal(totals.total, 3);
  assert.equal(totals.accuracy, 0.667);
  assert.equal(totals.answerable.accuracy, 0.5);
  assert.equal(totals.notFound.accuracy, 1);
  assert.equal(totals.pageHit.rate, 0.5);
  assert.deepEqual(totals.failures, [{ id: 'q02', reason: 'missing: x' }]);
});

test('summarize separates request failures from wrong answers', () => {
  const results = [
    { id: 'q01', kind: 'answerable', passed: true, pageHit: true, reason: 'ok' },
    {
      id: 'q02',
      kind: 'answerable',
      passed: false,
      requestError: true,
      pageHit: null,
      reason: 'request failed: 500',
    },
  ];
  const totals = summarize(results);
  assert.equal(totals.accuracy, 0.5);
  assert.equal(totals.requestErrors, 1);
  assert.equal(totals.answeredAccuracy, 1);
});

test('every expected fact is really in the sample document', () => {
  const text = normalize(source);
  for (const question of questions.questions.filter((q) => q.kind === 'answerable')) {
    for (const variants of question.expect) {
      assert.ok(
        variants.some((variant) => text.includes(normalize(variant))),
        `${question.id}: none of ${variants.join(' | ')} appears in sample-document.md`,
      );
    }
  }
});

test('every not-found question is really unanswerable from the sample document', () => {
  const text = normalize(source);
  for (const question of questions.questions.filter((q) => q.kind === 'not_found')) {
    assert.ok(question.absent?.length, `${question.id} needs an "absent" list`);
    for (const term of question.absent) {
      assert.ok(
        !text.includes(normalize(term)),
        `${question.id}: "${term}" does appear in sample-document.md, so the question is answerable`,
      );
    }
  }
});
