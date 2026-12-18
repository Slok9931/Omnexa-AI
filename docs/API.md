# API reference

All routes are served by the gateway (`http://localhost:8000`). Except `/auth/*` and `/health`, they require the `sessionId` cookie set at sign-in; otherwise they answer `401`. Send `credentials: "include"` from browsers.

Errors share one shape: `{ "message": "...", "code": "...", "requestId": "...", "details"?: [...] }`.
Common codes: `VALIDATION_FAILED` (400), `UNAUTHORIZED` (401), `RATE_LIMITED` (429, with `Retry-After`), `ROUTE_NOT_FOUND`/`NOT_FOUND` (404).

## Auth

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| POST | `/auth/login` | `{ token }` Firebase ID token | Sets the session cookie, returns `{ user }`. Limited per IP |
| GET | `/auth/logout` | | Deletes the session |
| GET | `/me` | | `{ _id, name, email, avatar }` |
| GET | `/preferences` | | `{ customInstructions, defaultAgent }` |
| GET | `/preferences/llm` | | `{ enabled, keys: { <provider>: { connected, hint } }, models: { <slot>: { provider, model } } }`. Never contains a key. `enabled: false` when the server has no `KEY_ENCRYPTION_SECRET` |
| PUT | `/preferences/llm` | `{ keys?: { openai\|anthropic\|google\|openrouter: string\|null }, models?: { auto\|chat\|...: { provider, model }\|null } }` | `null` removes a key or clears a slot. A model needs a key for its provider (422 `LLM_KEY_REQUIRED`); the `image` slot only accepts providers that can draw (422 `LLM_PROVIDER_CANNOT_CREATE`); removing a key drops the models that used it |
| POST | `/preferences/llm/test` | `{ provider, apiKey? }` (omit `apiKey` to test the saved key) | `{ ok, provider, models: string[], imageModels: string[] }`; 422 `PROVIDER_KEY_INVALID`, 502 `PROVIDER_UNAVAILABLE`. Rate limited per user |
| PUT | `/preferences` | any of `customInstructions` (≤1500 chars), `defaultAgent`, `webContext` (boolean) | `defaultAgent` ∈ `auto, chat, search, coding, diagram, rag, pdf, ppt, image`; `webContext` (default `true`) allows web research before PDFs, decks, diagrams and code |

## Chat

| Method | Path | Body / query | Returns |
| --- | --- | --- | --- |
| GET | `/chat/create-conversation` | | the new conversation |
| GET | `/chat/get-conversations?q=` | optional search text (titles and messages) | conversations, pinned first |
| POST | `/chat/update-conversation` | `{ id, title? , pinned? }` | updated conversation |
| POST | `/chat/delete-conversation` | `{ id }` | `{ deleted: true }` (messages are deleted too) |
| POST | `/chat/get-messages` | `{ conversationId, limit? }` | messages, oldest first (latest `limit`, default 200) |
| POST | `/chat/delete-message` | `{ conversationId, messageId }` | `{ deleted: true }` |
| POST | `/chat/message-feedback` | `{ conversationId, messageId, feedback: "up" \| "down" \| null }` | `{ id, feedback }` |
| GET | `/chat/export-conversation?id=` | | Markdown attachment |

## Agent

Limited to 40 requests per 10 minutes per user by default.

Request body for both endpoints:

```json
{
  "conversationId": "<24-hex id>",
  "prompt": "string (required unless regenerate)",
  "agent": "auto | chat | search | coding | diagram | rag | pdf | ppt | image",
  "regenerate": false,
  "attachments": [{ "name": "notes.md", "content": "…" }]
}
```

Up to 5 attachments, 100,000 characters each (200,000 total). With `regenerate: true` the last reply is deleted and the last user message is answered again.

### `POST /agent/chat`

Waits for the full answer: `{ answer, images, artifacts, sources, message }`.

### `POST /agent/chat/stream` (Server-Sent Events)

Failures before streaming starts (unknown conversation, validation, rate limit) are ordinary JSON errors. Once streaming starts, events are:

| Event | Data | |
| --- | --- | --- |
| `meta` | `{ agent }` | The agent chosen |
| `status` | `{ message }` | Progress text ("Searching the web…") |
| `sources` | `{ sources: [{ title, url?, snippet, page?, documentId? }] }` | Citations. Web sources have a `url`; PDF sources have a `page` and no `url`. Also sent when web research ran before a PDF, deck, diagram or code answer |
| `token` | `{ text }` | A piece of the answer |
| `done` | `{ message }` | The saved assistant message (with `_id`, `artifacts`, `images`) |
| `title` | `{ title }` | Generated title, first exchange only. Sent as soon as it is generated, so it can arrive before `done` and even before `meta` |
| `error` | `{ message, code, status }` | Terminal; the stream then closes |

Closing the connection aborts generation; the partial answer is saved.

### `GET /agent/usage`

Token use for the signed-in user. Not counted against the chat rate limit.

```json
{
  "budget": 200000,
  "resetsAt": "2026-12-13T00:00:00.000Z",
  "today": { "tokens": 12430, "input": 9800, "output": 2630, "turns": 7 },
  "days": [{ "date": "2026-12-12", "tokens": 12430, "turns": 7 }],
  "byAgent": [{ "agent": "search", "tokens": 8100, "turns": 4 }]
}
```

`budget` is `null` when no daily limit is set. `days` holds the last 30 UTC days, oldest first. When the allowance is spent, `POST /agent/chat` and `/agent/chat/stream` answer `429` with code `DAILY_BUDGET_REACHED` and the budget, usage and reset time in `details`.

## Developer (allow-listed emails only)

Served through the gateway at `/agent/dev/*`. The gateway answers `403` unless the session's email is in `DEVELOPER_EMAILS`, and these routes are not counted against the chat rate limit. Responses hold timings, agents, outcomes and token counts, never message text.

| Route | Returns |
| --- | --- |
| `GET /agent/dev/access` | `{ "allowed": true \| false }` for the signed-in user. Any signed-in user may call it. |
| `GET /agent/dev/summary?days=1\|7\|30` | The six metrics and their breakdowns (`taskSuccess`, `toolSelection`, `relevance`, `faithfulness`, `latency`, `cost`, `byAgent`, `daily`). Rates are `null` when there is no data. |
| `GET /agent/dev/turns?limit=25` | The latest turns, newest first (up to 100). |
| `GET /agent/dev/eval/routing` | The last routing check and how many labelled prompts exist. |
| `POST /agent/dev/eval/routing` | Runs the routing check. `409 EVAL_BUSY` if one is running, `429 EVAL_COOLDOWN` if one finished a moment ago. |

## Documents (PDF Q&A)

PDFs belong to one conversation. Uploading needs `GOOGLE_API_KEY`, `MONGODB_URI`, and the MongoDB Atlas Vector Search index configured in `server/services/agent/rag/atlas-vector-index.json`; otherwise uploads answer `503 RAG_NOT_CONFIGURED` and listing returns `enabled: false`.

| Method | Path | Body / query | Returns |
| --- | --- | --- | --- |
| POST | `/agent/documents` | multipart: `conversationId`, `file` (PDF) | `201 { document: { id, filename, pages, chunks, size, uploadedAt } }` |
| GET | `/agent/documents?conversationId=` | | `{ enabled, limits: { maxMb, maxPages, maxDocuments }, documents }` |
| GET | `/agent/documents/:id/pdf` | | The stored PDF itself, `Content-Type: application/pdf`, for previewing or downloading it again |
| DELETE | `/agent/documents/:id` | | `{ deleted: true }` |

Upload errors: `400 INVALID_PDF` (not a PDF by its bytes), `413 FILE_TOO_LARGE` / `PDF_TOO_LONG`, `422 PDF_NO_TEXT` (scanned, image-only) or `PDF_ENCRYPTED`, `409 TOO_MANY_DOCUMENTS`, `404` (conversation not yours). Indexing runs inside the request, so long PDFs can take several seconds.

`POST /chat/save-message` also exists on the chat service, but it sits behind the
internal service key and the gateway does not route it, so it is not part of this
public surface.

Ask questions with `agent: "rag"` on the chat endpoints. With `agent: "auto"` the router picks `rag` only when the conversation has a PDF.

## Charts in generated files

The PDF and PPT agents accept an optional `chart` on each section or slide, produced by the model:

```json
{ "type": "bar | line | pie | doughnut", "title": "…", "labels": ["2021", "2022"],
  "series": [{ "name": "Runs", "values": [906, 1100] }], "unit": "%", "caption": "Source: …" }
```

Charts are validated (2 to 12 labels, at most 4 series, numeric values) and silently dropped if invalid.

## Health

`GET /health` (liveness) and `GET /ready` (dependency probes) exist on the gateway and on every service.
