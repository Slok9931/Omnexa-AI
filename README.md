# Omnexa AI

An AI workspace where one chat box routes your request to the right specialist agent: conversation, live web search with citations, coding, diagrams, PDFs, PowerPoint decks and images.

![stack](https://img.shields.io/badge/React-19-61dafb) ![stack](https://img.shields.io/badge/Node-22-339933) ![stack](https://img.shields.io/badge/LangGraph-agents-7c3aed) ![ci](https://img.shields.io/badge/tests-76%20passing-brightgreen)

## Features

**Agents**

| Agent | What it does |
| --- | --- |
| Auto | Picks the agent for you: deterministic rules first, a validated LLM router second |
| Chat | General conversation, streamed token by token |
| Search | Live web search (Tavily); answers cite numbered sources shown as chips |
| Coding | Explains and debugs code, or builds a multi-file project you can preview and download as a ZIP |
| Diagram | Flowcharts, sequence, ER, class, state, Gantt and mind maps as Mermaid, rendered inline with SVG export |
| PDF / PPT | Generates a formatted document or a slide deck and hosts the file |
| Image | Generates an image from a prompt |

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
  GW --> Redis[("Redis<br/>sessions, limits")]
  Auth --> Redis
  Agent -->|"history, messages"| Chat
  Agent -->|"preferences"| Auth
  Agent --> LLM["Groq, OpenRouter,<br/>Tavily, Cloudinary"]
```

- **Gateway** is the only public entry point. It resolves the session cookie in Redis, strips any client-supplied identity headers, attaches the verified `X-User-Id` plus a shared `X-Internal-Key`, rate-limits (per user on `/agent`, per IP on `/auth`) and streams responses through, which SSE requires.
- **Auth** verifies Firebase Google sign-in, creates sessions and stores user preferences.
- **Chat** owns conversations and messages. Every operation is scoped to the calling user; someone else's id looks like a 404.
- **Agent** runs one *turn*: check ownership, save the user message, run the LangGraph (`router` → agent, with `search → chat`), stream tokens, save the reply.

Services trust each other through `INTERNAL_API_KEY` (required in production). `server/shared/` holds the common foundation: validated config, structured logging, typed errors, request ids, rate limiter, health checks.

## Getting started

Requires Node 22, MongoDB, Redis, a Firebase project (Google sign-in) and API keys for the providers you want to use.

```bash
# 1. Backend (npm workspaces: one install for all services)
cd server
npm install
cp gateway/.env.example gateway/.env          # then repeat for services/auth, chat, agent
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

| Variable | Service | Notes |
| --- | --- | --- |
| `INTERNAL_API_KEY` | all | Same value everywhere; required when `NODE_ENV=production` |
| `MONGODB_URI` | auth, chat | |
| `REDIS_URL` | gateway, auth | |
| `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `TAVILY_API_KEY` | agent | Chat/PDF/PPT/image/diagram use Groq, coding uses OpenRouter, search uses Tavily |
| `CLOUDINARY_*` | agent | Hosts generated files and images |
| `GROQ_MODEL`, `GROQ_FAST_MODEL`, `CODING_MODEL`, `CODING_MAX_TOKENS` | agent | Swap models without code changes |
| `AGENT_RATE_LIMIT_MAX` / `_WINDOW_SECONDS` | gateway | Default 40 requests per 10 minutes per user |
| `VITE_SERVER_URL`, `VITE_FIREBASE_API_KEY` | client | Build-time |

## API

See [docs/API.md](docs/API.md) for every route and the SSE event protocol.

## Development

```bash
cd server && npm test && npm run lint && npm run format:check
cd client && npm test && npm run lint && npm run build
```

- **Server (54 tests, `node:test`)**: shared foundation, gateway (auth, spoofing, rate limits, SSE pass-through), auth flows, chat ownership/IDOR regressions, and the agent service end to end through the real LangGraph with fake models (routing, streaming, regenerate, attachments, abort).
- **Client (22 tests, Vitest)**: SSE parser, API errors, grouping, attachment rules, Redux slices.
- CI runs both on every push (`.github/workflows/ci.yml`).

```
server/
  shared/            config, logger, errors, http middleware, rate limiter
  gateway/           proxy, session auth, rate limits
  services/auth/     login, sessions, preferences
  services/chat/     conversations, messages, export
  services/agent/    graph/, agents/, turn service, SSE controller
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
- Never commit `.env` files or `serviceAccountKey.json` (both are git-ignored).
