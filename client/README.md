# Omnexa AI client

The web app. A single chat box routes each request to a specialist agent, and
answers can carry artifacts: generated files, diagrams, PDFs, decks and images.

## Stack

- React 19 with Vite
- Redux Toolkit for session, conversation, message and UI state
- Tailwind CSS v4 (through `@tailwindcss/vite`)
- Firebase Authentication with Google sign-in
- `react-markdown` with `remark-gfm` and `rehype-highlight`; Mermaid is loaded on
  demand the first time a diagram appears

## Run it

The app talks to the API gateway, so start the backend first (see the root
README). Then:

```bash
npm ci
cp .env.example .env     # fill in VITE_SERVER_URL and the Firebase web config
npm run dev              # http://localhost:5173
```

`VITE_SERVER_URL` defaults to `http://localhost:8000`. The Firebase values are
public identifiers from the Firebase console; only `VITE_FIREBASE_API_KEY` is
required, the rest fall back to the original project's defaults.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server with HMR |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run lint` | ESLint, including the React hooks rules |
| `npm test` | Vitest suite (SSE parser, API errors, grouping, attachments, slices) |

## Layout

```
src/
  components/   chat surface, markdown and mermaid rendering, artifact panel, sidebar
  pages/        Home (shell) and LoginPage
  features/     API calls: session, conversations, messages, preferences
  redux/        slices for user, conversations, messages, ui
  hooks/        chat streaming, hotkeys
  utils/        SSE parser, axios instance, artifact helpers
```

Chat streaming is Server-Sent Events: `hooks/useChatStream` reads the stream and
dispatches deltas, so the reducer stays the single source of truth for a message
that is still arriving.

## Notes

- The production build is served by Vercel; `vercel.json` holds the SPA rewrite.
- Node 22 is what CI, both Dockerfiles and Render use. `npm ci` prints an
  EBADENGINE warning from Firebase, which declares Node 24.12 or newer; the app
  builds, tests and runs on 22.
