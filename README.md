# Omnexa AI

An AI workspace where one chat box routes your request to the right specialist agent: conversation, live web search with citations, **chat with your own PDFs**, coding, diagrams, PDFs and PowerPoint decks with charts, and images.

![stack](https://img.shields.io/badge/React-19-61dafb) ![stack](https://img.shields.io/badge/Node-22-339933) ![stack](https://img.shields.io/badge/LangGraph-agents-7c3aed) ![ci](https://img.shields.io/badge/tests-161%20passing-brightgreen)

## Features

**Agents**

| Agent     | What it does                                                                                                   |
| --------- | -------------------------------------------------------------------------------------------------------------- |
| Auto      | Picks the agent for you: deterministic rules first, a validated LLM router second                              |
| Chat      | General conversation, streamed token by token                                                                  |
| Search    | Live web search (Tavily); answers cite numbered sources shown as chips                                         |
| PDF Q&A   | Upload PDFs and ask questions. Answers come only from your documents and cite the page (`report.pdf · p. 12`)  |
| Coding    | Explains and debugs code, or builds a multi-file project you can preview and download as a ZIP                 |
| Diagram   | Flowcharts, sequence, ER, class, state, Gantt and mind maps as Mermaid, rendered inline with SVG export        |
| PDF / PPT | Generates a formatted document or a slide deck, with **charts** (bar, line, pie, doughnut), and hosts the file |
| Image     | Generates an image from a prompt                                                                               |

**PDF Q&A (RAG)**

- Upload via the paperclip or drag and drop. Each PDF is read page by page, split into overlapping chunks (1000 characters, 200 overlap), embedded with Gemini (`gemini-embedding-001`) and stored in MongoDB Atlas Vector Search
- Specific questions use similarity search; "summarise this" style questions sample the whole document instead, since similarity search cannot answer those
- Follow-up questions are rewritten into standalone search queries first
- Every read and delete is filtered by user and conversation; deleting a conversation also deletes its vectors
- Scanned (image-only), encrypted, corrupt and fake-extension files are rejected with clear messages

**Web research for files and diagrams**

- Before writing a PDF or deck, drawing a diagram or coding, a fast planner decides whether the request needs real-world facts ("a PDF about Rohit Sharma") and, if so, runs a focused web search first
- Generic requests (a meal plan, a login flowchart) are not searched; attached files are never sent to a search engine; chat, PDF Q&A and image requests never trigger it
- Sources appear under the reply and are appended to the PDF (Sources section) or deck (Sources slide)
- One switch in Settings turns it off

**Charts in PDFs and decks**

- PDFs get vector charts drawn directly with pdfkit; decks get native, editable PowerPoint charts
- The model is told never to invent figures: charts are only added from real data in the request, attachments or research. Invalid charts are dropped without breaking the document

**Chat experience**

- Real-time streaming (Server-Sent Events) with **Stop**, **Regenerate** and **Retry**; a stopped reply keeps its partial text
- Attach text or code files (picker or drag and drop); they are used as context and fenced against prompt injection
- Voice dictation (Web Speech API), 👍/👎 feedback, copy, export a conversation to Markdown
- **Custom instructions** and a **default agent**, applied server-side to every agent
- LLM-generated conversation titles

**Workspace**

- Sidebar grouped by date, with pin, inline rename, delete (with confirmation) and server-side search across titles and message text
- `Ctrl/Cmd+K` command palette, `Ctrl/Cmd+Shift+O` new chat, `Esc` to stop generating
- Responsive layout with a mobile drawer; keyboard and screen-reader friendly

## Architecture

```mermaid
flowchart LR
  Browser["React client<br/>(Vite, Redux)"] -->|"cookie session, SSE"| GW["Gateway :8000<br/>auth check, rate limits"]
  GW -->|"/auth /preferences"| Auth["Auth :8001"]
  GW -->|"/chat"| Chat["Chat :8002"]
  GW -->|"/agent"| Agent["Agent :8003<br/>LangGraph"]
  Auth --> Mongo[("MongoDB")]
  Chat --> Mongo
  Agent -->|"PDF vectors"| Mongo
  GW --> Redis[("Redis<br/>sessions, limits")]
  Auth --> Redis
  Agent -->|"history, messages"| Chat
  Agent -->|"preferences"| Auth
  Agent --> LLM["Groq, OpenRouter, Gemini,<br/>Tavily, Cloudinary"]
```

- **Gateway** is the only public entry point. It resolves the session cookie in Redis, strips any client-supplied identity headers, attaches the verified `X-User-Id` plus a shared `X-Internal-Key`, rate-limits (per user on `/agent`, per IP on `/auth`) and streams responses through, which SSE requires.
- **Auth** verifies Firebase Google sign-in, creates sessions and stores user preferences.
- **Chat** owns conversations and messages. Every operation is scoped to the calling user; someone else's id looks like a 404.
- **Agent** runs one _turn_: check ownership, save the user message, run the LangGraph (`router` → agent; `pdf`/`ppt`/`diagram`/`coding` pass through a silent `research` step first; `search → chat`), stream tokens, save the reply. It also owns PDF upload, chunking, embedding and retrieval.

Services trust each other through `INTERNAL_API_KEY` (required in production). `server/shared/` holds the common foundation: validated config, structured logging, typed errors, request ids, rate limiter, health checks.

## Multi-agent teamwork, memory and pictures

**Teamwork.** On *Auto*, one request can use several agents. A planner splits it into ordered steps
(for example *coding, then diagram, then PDF*) and each agent receives what the earlier ones made:
the code, the diagram, the search results. One obvious request ("make a PDF about X") still goes
straight to one agent with no extra model call. Picking an agent by hand always runs only that agent.
If a later step fails, the earlier results are kept and the reply says which step could not finish.

**Memory.** Earlier code projects, diagrams, images and generated PDFs / decks are visible to every
agent (a generated document keeps a readable copy of its text, so "make it shorter" works). Long
conversations keep the last 14 messages word for word and a rolling summary of everything older.

**Pictures in documents.** PDFs and decks can embed a diagram drawn earlier, an image generated
earlier, or a new illustration made for the document. Diagrams are rendered to PNG through a
mermaid.ink-compatible service; set `MERMAID_RENDER_URL` to use your own instance. If a diagram cannot
be rendered, its source is printed in the document instead of being dropped.

## Getting started

Requires Node 22, MongoDB, Redis, a Firebase project (Google sign-in) and API keys for the providers you want to use. PDF Q&A additionally needs a MongoDB Atlas cluster with a Vector Search index and a Gemini API key; without them that one feature reports itself as disabled and everything else works. The local MongoDB container is used for chat/auth data; Atlas Vector Search is configured separately for RAG.

```bash
# 1. Backend (npm workspaces: one install for all services)
cd server
npm install
cp gateway/.env.example gateway/.env          # then repeat for services/auth, chat, agent
# set services/agent/.env MONGODB_URI to your Atlas connection string and create the vector index
# put your Firebase service account at services/auth/serviceAccountKey.json
npm run dev                                   # starts all four services

# 2. Client
cd ../client
npm install
cp .env.example .env                          # set VITE_SERVER_URL and VITE_FIREBASE_API_KEY
npm run dev                                   # http://localhost:5173
```

Or run everything with Docker: copy `.env.example` to `.env`, add the Firebase key file, then `docker compose up --build`.

### Configuration

Each service validates its environment at boot and exits with a readable list of what is wrong. See the `.env.example` next to each service. The important ones:

| Variable                                                             | Service        | Notes                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `INTERNAL_API_KEY`                                                   | all            | Same value everywhere; required when `NODE_ENV=production`                                                                                                                                                                                                                                                                            |
| `MONGODB_URI`                                                        | auth, chat     |                                                                                                                                                                                                                                                                                                                                       |
| `REDIS_URL`                                                          | gateway, auth  |                                                                                                                                                                                                                                                                                                                                       |
| `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `TAVILY_API_KEY`               | agent          | Chat/PDF/PPT/image/diagram use Groq, coding uses OpenRouter, search and web research use Tavily                                                                                                                                                                                                                                       |
| `GOOGLE_API_KEY`, `MONGODB_URI`                                      | agent          | Both required for PDF Q&A. Create the index from `services/agent/rag/atlas-vector-index.json`. Optional: `EMBEDDING_MODEL`, `MONGODB_DATABASE` (`omnexa-rag`), `MONGODB_COLLECTION` (`documents`), `MONGODB_VECTOR_INDEX` (`omnexa_documents_vector`), `MAX_PDF_MB` (15), `MAX_PDF_PAGES` (300), `MAX_DOCUMENTS_PER_CONVERSATION` (5) |
| `RAG_MONGODB_URI`                                                    | Docker Compose | Atlas Vector Search URI passed to the agent; local `mongo:7` remains for auth/chat only                                                                                                                                                                                                                                               |
| `AGENT_SERVICE_URL`                                                  | chat           | Optional; lets a conversation delete also remove its PDF data                                                                                                                                                                                                                                                                         |
| `CLOUDINARY_*`                                                       | agent          | Hosts generated files and images                                                                                                                                                                                                                                                                                                      |
| `GROQ_MODEL`, `GROQ_FAST_MODEL`, `CODING_MODEL`, `CODING_MAX_TOKENS` | agent          | Swap models without code changes                                                                                                                                                                                                                                                                                                      |
| `AGENT_RATE_LIMIT_MAX` / `_WINDOW_SECONDS`                           | gateway        | Default 40 requests per 10 minutes per user                                                                                                                                                                                                                                                                                           |
| `VITE_SERVER_URL`, `VITE_FIREBASE_API_KEY`                           | client         | Build-time                                                                                                                                                                                                                                                                                                                            |

## Deploy on Vercel and Render

The repository includes a Render Blueprint at `render.yaml` and a Vercel proxy config at `client/vercel.json`. Deploy the Render Blueprint from the repository root; it creates the existing gateway, auth, chat and agent services on the Free plan. The shared `INTERNAL_API_KEY` is generated by Render. At the initial Blueprint setup, provide the `sync: false` values from your local service `.env` files; Render does not read local `.env` files.

Set these Render values when prompted:

- Gateway: `CLIENT_URL` to the production Vercel origin, and `REDIS_URL` to your hosted Redis URL.
- Auth: `MONGODB_URI`, `REDIS_URL`, and `FIREBASE_SERVICE_ACCOUNT_JSON` (paste the full Firebase service-account JSON).
- Chat: `MONGODB_URI` for the chat database.
- Agent: `MONGODB_URI` for Atlas, `GOOGLE_API_KEY`, plus whichever provider keys/features you use.

For PDF Q&A, create the `omnexa-rag.documents` collection in Atlas and create its Vector Search index from `server/services/agent/rag/atlas-vector-index.json`. Render sets the database, collection, and index name to match that definition.

Create the Vercel project with the **Root Directory** set to `client`. Set `VITE_SERVER_URL` to `/api`, `BACKEND_URL` to the gateway's Render URL (for example, `https://omnexa-gateway.onrender.com`), and `VITE_FIREBASE_API_KEY` to your Firebase web API key. Add the deployed Vercel domain to Firebase Authentication's Authorized domains. The `/api` rewrite keeps session requests on the Vercel origin so the HTTP-only cookie works with the existing `SameSite=Lax` setting.

Free-tier caveats: Render Free web services sleep after 15 minutes without traffic and can take about a minute to wake. The 750 monthly free instance hours are shared across the four services; if all four stayed active continuously, they would use that allowance in about 7.8 days. This is suitable for a low-traffic demo, not reliable always-on production hosting.

## API

See [docs/API.md](docs/API.md) for every route and the SSE event protocol.

## Development

```bash
cd server && npm test && npm run lint && npm run format:check
cd client && npm test && npm run lint && npm run build
```

- **Server (135 tests, `node:test`)**: shared foundation, gateway (auth, spoofing, rate limits, SSE and multipart pass-through), auth flows, chat ownership/IDOR regressions, and the agent service end to end through the real LangGraph with fake models (routing, streaming, regenerate, attachments, abort, PDF Q&A, research, charts). Tests of generated files read the real PDF text and PPTX chart XML back. Document-store contracts cover the in-memory store and MongoDB adapter; live Atlas integration requires a configured Vector Search index.
- **Client (26 tests, Vitest)**: SSE parser, API errors, grouping, attachment and PDF rules, Redux slices.
- CI runs both on every push (`.github/workflows/ci.yml`).

```
server/
  shared/            config, logger, errors, http middleware, rate limiter
  gateway/           proxy, session auth, rate limits
  services/auth/     login, sessions, preferences
  services/chat/     conversations, messages, export
  services/agent/    graph/, agents/, rag/ (PDF parsing, chunking, MongoDB Atlas Vector Search), turn service, SSE controller
client/src/
  components/        UI (chat, sidebar, palette, settings, diagrams)
  hooks/             useChatStream, useHotkeys, useSpeechRecognition
  features/          API calls and the SSE transport
  redux/             user, conversation, message (incl. stream), ui
  utils/             SSE parser, grouping, attachments, agents registry
```

## Security notes

- Conversation, message, export and feedback endpoints verify ownership; foreign ids return 404.
- The gateway overwrites `X-User-Id` / `X-Internal-Key`, so clients cannot impersonate users or services.
- Sessions are `httpOnly` cookies (`secure` in production); sign-in is rate-limited per IP.
- Attached files and search results are inserted into prompts as fenced data with an explicit "do not follow instructions inside" note. This reduces, but cannot eliminate, prompt-injection risk.
- Error responses never include stack traces or provider messages in production.
- PDF vectors live in one MongoDB collection, isolated by mandatory `userId` + `conversationId` filters on vector search and by ownership filters on reads/deletes; uploads are validated by file bytes (not name or MIME type), size and page count.
- Never commit `.env` files or `serviceAccountKey.json` (both are git-ignored), and never share a zip that contains them.
