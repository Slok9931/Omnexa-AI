# PDF Q&A eval

Twenty question and expected-answer pairs over one committed PDF, run against a
live deployment through the same endpoint the browser uses.

It measures one thing: given a document, does the PDF Q&A path answer from it
correctly and decline what it does not contain. It does not measure retrieval
precision (see Limits).

## Files

| File | What it is |
| --- | --- |
| `sample-document.pdf` | A three-page fictional operations review. Committed so the eval is reproducible. |
| `sample-document.md` | The source text the PDF is generated from. Edit this, regenerate, commit both. |
| `make-sample-pdf.py` | Builds the PDF from the markdown (`python3 eval/make-sample-pdf.py`, needs `reportlab`). |
| `questions.json` | The pairs. `expect` lists the facts an answer must contain; `kind: not_found` must be declined. |
| `run-eval.mjs` | Creates a conversation, uploads the PDF, asks every question, scores, prints, writes `eval/results/`. |
| `score.mjs` | The scorer. String matching, no model, so a run costs nothing extra and re-scores identically. |
| `score.test.mjs` | Unit tests for the scorer, including a check that every expected fact is really in the source document. |
| `results/` | Recorded runs, one JSON file each, with every answer, source list and timing. Git-ignored, so a run stays on your machine; `run-2026-12-11T14-09-57-578Z.json` is the one run kept in the repo as the recorded result below. |

## Running it

```bash
# Either a session cookie, with or without the "sessionId=" prefix
OMNEXA_SESSION_COOKIE=... node eval/run-eval.mjs

# or a Firebase ID token, exchanged at /auth/login for a session
OMNEXA_FIREBASE_TOKEN=... node eval/run-eval.mjs
```

With neither, it prints why it skipped and exits 0, so CI stays green without
secrets. In CI the job runs `node --test eval/score.test.mjs` always, and the
live run only when `OMNEXA_SESSION_COOKIE` is set as a repository secret.

To get a cookie by hand: sign in to the app, open DevTools, Application, Cookies,
and copy the `sessionId` value. It lasts seven days.

| Variable | Default | |
| --- | --- | --- |
| `OMNEXA_BASE_URL` | `https://omnexa-ai-iota.vercel.app/api` | API base, including `/api` when going through the Vercel rewrite |
| `OMNEXA_EVAL_DELAY_MS` | `4000` | Pause between questions |
| `OMNEXA_EVAL_RETRIES` | `2` | Retries per question when the request itself fails |
| `OMNEXA_EVAL_STATE` | unset | Resume file. Each answered question is written as it lands |
| `OMNEXA_EVAL_MIN_ACCURACY` | unset | Exit 1 below this accuracy, e.g. `0.8`. Off by default |

### Rate limits and resuming

The gateway allows 40 agent requests per 10 minutes per user, so a full run can
outlast its budget. Give it a state file and run it again; it keeps the
conversation, skips questions that already have an answer, and retries the ones
that failed:

```bash
export OMNEXA_SESSION_COOKIE=...
export OMNEXA_EVAL_STATE=/tmp/omnexa-eval.json
node eval/run-eval.mjs     # pass 1
node eval/run-eval.mjs     # pass 2, resumes where it stopped
```

Answers are stored raw and scored at the end, so fixing the scorer re-scores the
existing answers instead of asking the app again.

## Scoring

`expect` is a list of groups. Each group lists acceptable spellings of one fact,
and every group must match. `q12` passes on "238,400" or "238400" plus one of
"6 hours 41", "6 hours and 41", "6h 41". Matching ignores case, markdown,
thousands separators, `percent`/`%`, unicode dashes (models write `T‑3` with a
non-breaking hyphen) and narrow no-break spaces.

A `not_found` question passes only when the answer declines: the app's own
"I couldn't find this information in the uploaded PDF" or an equivalent
statement that the document does not cover it. An invented figure fails.

A failed HTTP request is recorded as `requestError` and counted in `accuracy`
(a user would experience it as a failed answer), but reported separately, and
`answeredAccuracy` gives the figure with those excluded.

## Recorded run

11 December 2026, against `https://omnexa-ai-iota.vercel.app`, as the account
owner. Overall 20/20, answerable 17/17, refusals 3/3, median answer 6.6 s,
slowest 87.5 s. `results/run-2026-12-11T14-09-57-578Z.json` has every answer and
source list. It took five passes because of the rate limit and one 502 from the
proxy.

## Limits

- **It does not test retrieval.** The document chunks into six pieces and the
  retriever asks for six, so every question receives the whole document. Every
  answer's sources list all three pages, which confirms it. A real retrieval
  eval needs a longer document with similar-looking clauses, a recall-at-k
  metric on the retrieved chunks, and a distractor document in the conversation.
- **One document, twenty questions.** Enough to catch a broken answer path, not
  enough to claim general accuracy.
- **Matching is lexical.** An answer that states a fact in words the groups do
  not list fails. Keep `expect` narrow (numbers, names, dates) and add variants
  when a legitimate phrasing fails.
- **It writes to the real account.** A run creates a conversation in the user's
  workspace. Delete it afterwards if that matters.
