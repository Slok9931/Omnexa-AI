# How Omnexa picks the right agent

Omnexa has eight specialist agents behind one chat box. Deciding which one should answer a message is the first thing that happens on every turn, and it is easy to get wrong in both directions: ask a language model every time and you pay for latency and tokens on requests that were never ambiguous; use only rules and you cannot tell a question that needs the web from one that does not.

Omnexa layers the two. Cheap, predictable checks go first. The model is only asked when they cannot decide, and its answer is treated as untrusted input. This post walks through that design and why each layer exists. The code is in `server/services/agent/graph/` and `server/services/agent/utils/routing.js`.

```mermaid
flowchart TD
  M[User message] --> F{Agent chosen in the UI?}
  F -- yes --> One[One-step plan: that agent]
  F -- no --> R{Rules: exactly one obvious deliverable,<br/>no chaining words?}
  R -- yes --> One
  R -- no --> P[Planner LLM<br/>sees the last 4 messages]
  P --> V[Validate and normalise the plan]
  V -- empty or invalid --> H{Rules found deliverables?}
  P -- error --> H
  H -- yes --> Hits[Plan from the named deliverables]
  H -- no --> Chat[Fall back to chat]
  V -- ok --> Plan[Plan of 1 to 4 steps]
  One --> Plan
  Hits --> Plan
  Chat --> Plan
```

## Layer 0: the user's explicit choice wins

If the person picked an agent in the composer, the plan is that agent and nothing else. No rules run and no model is called. Overriding a visible choice would be the one routing mistake users notice immediately.

## Layer 1: rules for the obvious cases

Four agents have a rule: PDF, PowerPoint, diagram and image. Each rule needs both an action verb and a target noun, for example "make", "draft" or "export" followed within a short distance by "pdf" or "slides". Requiring both is what keeps "explain what a PDF is" out of the PDF agent.

When exactly one rule matches and the message does not chain tasks ("and then", "also", "followed by"), the request goes straight to that agent. There is no model call, so the decision is effectively instant, costs nothing, behaves identically every time and is covered by ordinary unit tests.

Rules deliberately stop there. Chat, web search, coding and PDF Q&A cannot be recognised by keywords with enough precision, so they are left to the next layer.

## Layer 2: a planner for everything else

Anything the rules cannot settle goes to a fast model acting as a planner. It is given:

- a short description of each agent, including PDF Q&A only when the conversation has uploaded documents
- the last four messages, each truncated, so that "now make that a deck" can be understood
- the deliverables the rules already spotted, as a hint

It answers with JSON steps, or just an agent name. Most requests need one agent. A request that clearly needs several gets an ordered plan, for example coding first and then a PDF that explains the code. The prompt tells it to put agents that gather or create material before agents that package it, to use at most four steps and never to repeat an agent.

## Layer 3: treat the model's answer as untrusted

The planner's output is parsed and cleaned before anything runs:

- only known agent names survive; anything else is dropped
- the same agent cannot appear twice, and no more than four steps are kept
- `rag` is dropped unless the conversation really has documents
- each step's task is length-limited, and falls back to the user's own message if it is missing
- PDF and PowerPoint steps are moved to the end, because they consume what the other steps produce
- a bare agent name is accepted as well as JSON, since models sometimes ignore the format

If the cleaned plan is empty, it is as if the planner said nothing.

## Layer 4: degrade, never crash

When the planner throws or returns nothing usable, the rules' findings are used to build a plan ("a diagram and a PDF" still becomes diagram then PDF). If there are none, the answer is plain chat. A router failure therefore costs some precision, not the whole request.

## After routing: the plan becomes a graph run

The plan runs through a LangGraph state graph:

```
memory -> router -> dispatch -> [research ->] agent -> advance -> dispatch ... -> finalize
```

Each step's output stays in shared state, so a later step can use what an earlier one made. A single-step plan behaves like a plain one-agent graph: no extra events and no rewritten prompts. In a multi-step plan, a failing step is caught, the user gets a plain-language note, and the work from earlier steps is kept instead of the whole turn being thrown away.

## Keeping the bill visible

Routing decides where tokens go, so Omnexa also records how many. Every model client carries a LangChain callback that reports token counts, using the provider's numbers when present and an estimate otherwise. Each turn runs inside an `AsyncLocalStorage` scope, so the callback knows which turn a call belongs to, and the totals are written once per turn to a per-user, per-day counter in Redis. That feeds the Usage page and a daily allowance that is checked before a message is saved. Identical web searches are cached for an hour. Redis problems never block a chat: reads fall back to zero and writes are logged.

## Trade-offs

- **The rules are English regexes with narrow coverage.** Other languages and unusual phrasing fall through to the planner, which costs one model call but still works.
- **The chaining check is blunt.** Words like "also" or "then" send a request to the planner even when one agent would have been enough.
- **The planner prompt is a tuning surface.** Changing its wording can change routing, so it needs tests.
- **Usage numbers are approximate.** Estimates are used when the provider reports no counts, a multi-agent turn is credited to its last agent, and the daily check happens before a turn, so a single long turn can overshoot.
- **Routing quality has not been measured yet.** The eval harness in `eval/` covers PDF Q&A only. A set of prompts with the expected agent, run on every change, is the obvious next step, and it would show how often each layer decides.

## Principles

1. Put the cheapest check first. Spend model calls only where rules cannot decide.
2. Validate everything a model returns before acting on it.
3. Prefer a worse answer to no answer. Every layer has a fallback.
4. Keep the harness testable. The whole path runs in tests with fake models, so routing, failure handling and metering are checked without API keys.
