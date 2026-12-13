# Case study: Omnexa AI

A multi-agent workspace, what its shape costs, and two failures that looked like model bugs and were not.
Written 11 December 2026 against `main` at `0ecb074`.

## What it is

Omnexa AI is a chat workspace where one input box routes each request to a specialist: general chat, live web search with citations, Q&A over your own uploaded PDFs, code explanation and project building, Mermaid diagrams, generated PDFs and slide decks with charts, and images. It is built as four Node services behind a gateway, with a LangGraph agent graph in the middle and MongoDB Atlas Vector Search for document retrieval.

## Shape of the system

```
Browser (React 19, Redux, Vite)
  |  session cookie, Server-Sent Events
  v
Gateway :8000            cookie -> Redis session, per-user rate limits,
  |                      injects X-User-Id, streams responses through
  +--> auth :8001        Firebase token -> session, preferences
  +--> chat :8002        conversations, messages, attachments, export
  +--> agent :8003       the graph below
                           |
      memory -> router -> dispatch -> [research] -> agent -> advance -> ... -> finalize
                           |                        |
                    deterministic rules       chat | search | rag | coding
                    then planner LLM          pdf  | ppt    | diagram | image
```

**Why four services.** The gateway is the only place that knows who is calling. It resolves the session cookie to a user in Redis, strips any inbound `X-User-Id` header so a browser cannot spoof identity, re-sets it from the verified session, adds an internal key, and proxies. Every downstream service can then trust a plain header and stay ignorant of auth. That is one place to get authorization right instead of four, and it is why the agent service never sees a cookie.

**Why a graph instead of a switch statement.** Most requests need one agent, but some need two in order: "build a calculator and explain it in a PDF" is a coding step whose output the PDF step consumes. The graph makes that a first-class case. State is an `Annotation.Root` where `stepResults`, `sources`, `images` and `artifacts` accumulate and everything else is last-write-wins, so a later step can read what an earlier one produced. A plan is an ordered array of `{agent, task}`, capped at four steps, with document builders forced last because they package what the others make.

**Why rules before the router.** `utils/routing.js` matches high-precision patterns ("make a PDF about X", "draw a flowchart") with a verb and a target noun required, so "explain what a PDF is" does not trip the PDF agent. A single hit with no chaining words goes straight to that agent with no model call. Everything else reaches a planner LLM whose reply is parsed, validated against the known agent ids, de-duplicated, and falls back to plain chat if it is nonsense. The tradeoff is a rule set that has to be maintained and can be wrong, which is exactly what the second failure below is about, in a different agent.

**Retrieval.** PDFs are parsed page by page, split into 1,000-character chunks with 200 overlap, embedded with Gemini (`gemini-embedding-001`, 3,072 dimensions), and stored in Atlas with `userId` and `conversationId` at the document root. `$vectorSearch` filters on both, so tenancy is enforced inside the index, not after it. Two retrieval paths exist: specific questions take the top 6 chunks by similarity, while "summarise this" style questions take evenly spaced chunks from every document, because cosine similarity cannot answer a question that is about the whole document. Follow-ups are rewritten into standalone queries before search.

**Streaming.** `/agent/chat/stream` writes SSE frames (`meta`, `status`, `sources`, `token`, `done`, and `title`, which goes out as soon as it is generated rather than at the end), with a heartbeat so proxies do not cut a long image or PDF job. Closing the connection aborts generation, and the partial text is kept and saved rather than discarded. The non-streaming `/agent/chat` endpoint returns the same content as JSON, which is what the eval harness uses.

## Decisions that mattered

**Tenancy inside the index.** Putting `userId` and `conversationId` in the search index as filter fields means a bug in application code cannot return another user's chunks, because the filter is part of the query Atlas executes. The cost is that the index definition is now load-bearing infrastructure, and a mismatch between the code's index name and the deployed index fails at query time, not at boot. See failure one.

**Two retrieval paths instead of one.** Pure similarity search answers "what is the reserve margin" and fails "what is this document about". The second path costs more tokens per turn (12 chunks instead of 6) and can include irrelevant text, but it turns a whole class of questions from "I couldn't find this" into an answer.

**Silent research before document agents.** A PDF, deck, diagram or code request first passes through a cheap planner that decides whether real-world facts are needed, and if so runs a web search whose sources are appended to the output. Attached files are never sent to a search engine. The tradeoff is one extra model call on every such request, and a plan the user does not see.

**A JSON output contract for the project builder.** The coding agent's project branch returns exactly `{"files":[{"name","content"}]}` and nothing else, because the artifact panel renders a live preview from `index.html` and offers a ZIP. Constraining the model this tightly is what makes preview possible, and it is also what made a Python question fail: the contract was written for front-end projects and the branch it guarded accepted any code request.

**Abort keeps partial work.** Aborting the request returns the text produced so far instead of throwing, so pressing Stop saves a partial answer. This makes cancellation cheap to get right and means an aborted turn still writes to the database.

## What actually broke

Both of these happened on 11 December 2026, on the deployed app, within two hours.

### 1. Retrieval returned nothing while the UI said the file was ready

**Symptom.** Upload a PDF, get the toast "sample.pdf is ready (1 page). Ask me anything about it.", ask a question, get "I couldn't find this information in the uploaded PDF." Every time. Asking a question whose answer was in the document produced the same sentence.

**What was assumed.** The upload toast was telling the truth, so the failure had to be downstream: the question was being mangled, or the model was refusing, or the chunks were being dropped after retrieval. The obvious next guess was a model problem, since the reply reads like a model deciding it cannot answer.

**How it was isolated.** Three steps, each one cheap:

1. Read the assistant messages back through the app's own API instead of the UI. Both had `agent: "rag"` and `sources: []`.
2. Search the code for every path that can produce that exact sentence. Only one exists: the branch in `agents/rag.agent.js` taken when `retrieveExcerpts` returns an empty array. The model never saw any document text. It was not a judgement about the question.
3. Look at the data. In Atlas, the collection `omnexa-rag.documents` held the chunk, its 3,072-dimension embedding, the right `userId` and `conversationId`, inserted at upload time. Parse, chunk, embed and insert had all worked.

The last step was the answer: the collection's Search Indexes tab said "No search indexes yet". The `omnexa_documents_vector` index that `documentStore.search` names in `$vectorSearch` had never been created. The README made creating it a manual step, and it had been skipped when the deployment moved to a new account.

**Why it was silent.** The search returned zero rows rather than raising, so the empty-excerpt branch looked exactly like a document that did not contain the answer. `documentStore.search` has no try/catch and no assertion that the index exists, so a missing index and a genuinely empty result are the same event downstream. That is the real defect: not the missing index, which is a setup step, but that the code had no way to tell "I searched and found nothing" apart from "I could not search".

**The fix.** Create the index from the definition already committed at `rag/atlas-vector-index.json` (vector field `embedding`, 3,072 dimensions, cosine, plus `userId` and `conversationId` as filter fields). No code change, no re-upload: the stored chunk became searchable as soon as the index reached READY. Verified on the live app with a fresh one-page PDF containing facts that exist nowhere else (a pilot start date and a budget): both came back correct, cited to page 1, with a page-level source chip.

**What I would change in code.** Assert the index at startup and in the readiness probe, so a deployment without it fails loudly instead of answering "I couldn't find this information" forever. Log the retrieved chunk ids and scores for every turn. A silent empty result cost more time than an error would have.

### 2. A Python request went into the front-end project builder

**Symptom.** With the Coding agent selected, "Write a tiny Python function named multiply that returns the product of two integers, with one example call" came back with no code: a short sentence saying the request could not be turned into a project.

**What was assumed.** Either the coding model could not write Python, or a custom instruction in Settings was steering it. Both were wrong. Settings were empty, the default agent was Auto, and the same model answers Python happily on the other branch.

**How it was isolated.** The agent has two branches chosen by a hand-rolled intent classifier. The classifier's label list had ten labels with no definitions and no option for "one function", so anything phrased as "write a function" landed on `CODE_GENERATION`. That label did not mean general code generation: the branch it selected was a front-end project generator whose prompt says "you turn the user's request into a complete, working front-end project", whose default stack is "HTML, CSS and JavaScript in three files", and which returns `{"files":[],"error":"..."}` when the request does not fit. The reply the user saw was the model quoting the branch's own scope back. The language-agnostic assistant branch below it was never reached.

Two details made it worse. The label test was `intent.includes('CODE_GENERATION')`, a substring match on the model's whole reply, so a rambling answer that merely mentioned the label routed there too. And `coding` is in `RESEARCH_AGENTS`, so a silent research call ran first and the UI showed "Building your project…" before refusing, which reads like the work was accepted.

**The fix.** Split the label into `PROJECT_GENERATION` (a runnable multi-file web project, previewable) and `CODE_GENERATION` (one function, script, query, algorithm or small file, in any language), parse the label exactly instead of by substring, and route only `PROJECT_GENERATION` to the project builder. Everything else falls through to the language-agnostic assistant. Two commits (`e9905cf`, `b5fb1d8`), plus a regression test that sends the Python prompt and asserts the project builder prompt is never used. Verified on the deployed app: the same request now returns a working `multiply` function.

A follow-up commit (`2ceb501`) removed the second half of the trap: a branch that cannot do its part used to hand its own internal sentence to the user. Now the model's sentence goes to the server log and the user gets one plain sentence.

**What this one is really about.** The classifier had no way to express "none of these", and no test covered a request outside the project builder's scope. The branch was correct for what it was built for. The routing into it was not, and nothing noticed.

## The eval, and what it actually measured

`eval/` holds twenty question and expected-answer pairs over one committed three-page PDF, a runner that drives the deployed app through the same `/agent/chat` endpoint the browser uses, and a scorer that matches facts rather than calling another model. Seventeen questions ask for facts stated in the document; three ask for facts it does not contain (a CEO's compensation, a billing headcount, a 2031 offshore wind cost) and must be declined rather than guessed.

Result on the live deployment, 11 December 2026, recorded locally with `eval/run-eval.mjs`:

| | |
| --- | --- |
| Overall | 20/20 (100%) |
| Answerable | 17/17 |
| Refusals (not in the document) | 3/3 |
| Median answer time | 6.6 s, slowest 87.5 s |

Read that as a narrow result, not a good one. The document is three pages, which chunks into six pieces, and the retriever asks for six. Every question therefore received the entire document as context, which the source lists confirm: every answer cited all three pages. The eval measures whether the model answers correctly from excerpts it was given. It does not measure retrieval, because retrieval had nothing to select from. A 100% here says the prompt and the answer path are sound on easy material. It says nothing about a 40-page contract with distractor clauses, which is the case that matters.

Three other things the measurement showed, none of them in the code:

- **The scorer was wrong before the app was.** Two questions failed on the first pass because the model writes `transformer T‑3` and `Thirty‑one` with a non-breaking hyphen, which a plain string match does not see. Fixed by folding unicode dashes and narrow spaces in `normalize`. The runner stores raw answers and scores at the end, so a scorer fix re-scores an old run instead of asking the app again.
- **The deployment rate-limits a burst.** The gateway allows 40 agent requests per 10 minutes per user, and one Vercel proxy call returned a 502. Measuring twenty questions took five passes, which is why the runner is resumable.
- **Answers cite in the wrong format.** The system prompt asks for `[1]`, `[2][3]`. The model emits `【2†L1-L3】`, a citation form from its own training, and the rendered answer shows it verbatim. That is a rendering and post-processing gap, not a retrieval one.

## What I would do next

1. **Make a missing index impossible to ship.** Check the index exists at startup and in `/ready`, fail the deploy if not, and log retrieved chunk ids with their scores. The bug was not the missing index; it was that nothing said so.
2. **Build the retrieval eval that this one is not.** A 30 to 50 page document with clauses that look similar, questions whose answers live on one page, and a recall-at-k metric on the retrieved chunks, plus a distractor document in the same conversation. Until that exists, "retrieval works" is an untested claim.
3. **Post-process citations.** Map the model's citation tokens to the excerpt numbers actually sent, and drop or repair the ones that do not match, so `[n]` in the answer and the source chip under it cannot disagree.
4. **Test the classifier against a labelled set.** Ten prompts per branch, asserting the chosen branch, would have caught failure two before a user did. A substring match on a model's prose is not a parser.
5. **Take the free tier out of the measurement loop.** Rate limits and proxy 502s cost more time than the answers did. Run the eval against a staging deployment with a fixed key.

## What is still weak

- **Broad-question detection is a regex.** `isBroadQuestion` matches "summarise", "key points", "what is this about". It works, it is fast, and it will miss the phrasing it has not seen.
- **The project builder's scope is enforced by a prompt.** Anything the classifier sends there is answered as a front-end project. The fix narrowed the entrance; it did not add a guard at the door.
- **History handling is a summarisation step with no evaluation.** `memory` digests older turns before every request. Nothing measures whether it drops a detail that a later question needed.
- **One model provider per role.** Chat, routing and titles share a Groq model; coding uses OpenRouter. A provider incident is an outage, and the free tier's rate limits are visible in normal use.
- **No test covers the failure that mattered.** The suite covers retrieval logic, the store contract, the graph and the routing rules, but nothing asserted that a broken search surfaces as an error. That is the test I would write first.
