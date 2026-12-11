import { useEffect, useState } from "react";
import { FcGoogle } from "react-icons/fc";
import { FileText, Lock, ShieldCheck } from "lucide-react";
import { AGENTS, getAgent } from "../utils/agents";
import InfinityLoader from "../components/InfinityLoader";

/* ------------------------------------------------------------------ */
/* Hero demo: a prompt is typed, then routed to the agent that fits.   */
/* ------------------------------------------------------------------ */

const DEMOS = [
  { agent: "search", prompt: "What are the biggest AI stories this week?", result: "Answer with numbered, cited web sources" },
  { agent: "rag", prompt: "What does the termination clause in my contract say?", result: "Answered from your PDF, cites contract.pdf · p. 12" },
  { agent: "diagram", prompt: "Draw a sequence diagram of an OAuth 2.0 login", result: "Mermaid diagram, rendered inline, exports as SVG" },
  { agent: "ppt", prompt: "Make a 6-slide pitch deck for a language-learning app", result: "PowerPoint deck with editable charts, ready to download" },
  { agent: "coding", prompt: "Build a Pomodoro timer with start, pause and reset", result: "Multi-file project with live preview and ZIP download" },
];

const TYPE_MS = 32;
const HOLD_MS = 2600;

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function RoutingDemo() {
  const [index, setIndex] = useState(0);
  const [typed, setTyped] = useState(0);
  const [still] = useState(prefersReducedMotion);

  const demo = DEMOS[index];
  const done = still || typed >= demo.prompt.length;
  const agent = getAgent(demo.agent);
  const Icon = agent.icon;

  useEffect(() => {
    if (still) return undefined;
    if (typed < demo.prompt.length) {
      const timer = setTimeout(() => setTyped((n) => n + 1), TYPE_MS);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => {
      setIndex((i) => (i + 1) % DEMOS.length);
      setTyped(0);
    }, HOLD_MS);
    return () => clearTimeout(timer);
  }, [typed, demo.prompt.length, still]);

  return (
    <div
      className="overflow-hidden rounded-2xl border border-white/10 bg-[#0a0b10]/80 shadow-[0_30px_80px_-30px_rgba(124,92,255,0.45)]"
      aria-label="Example: Omnexa routes a request to the right agent"
      role="group"
    >
      <div className="flex items-center gap-2 border-b border-white/8 px-4 py-2.5 text-xs text-slate-400">
        <span className="size-2 rounded-full bg-[#7c5cff]" />
        Omnexa · Auto
      </div>

      <div className="min-h-44 px-5 py-5 sm:min-h-40">
        <p className="min-h-14 text-[15px] leading-relaxed text-slate-100 sm:text-base">
          {still ? demo.prompt : demo.prompt.slice(0, typed)}
          {!done && <span className="ml-0.5 inline-block h-4 w-px translate-y-0.5 bg-violet-300" aria-hidden="true" />}
        </p>

        <div
          className={`mt-4 flex flex-col gap-2 transition-all duration-300 motion-reduce:transition-none ${done ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0"}`}
          aria-live="polite"
        >
          <span className="inline-flex w-fit items-center gap-2 rounded-full bg-[#7c5cff]/15 px-3 py-1 text-[13px] font-medium text-violet-200 ring-1 ring-[#7c5cff]/40">
            <Icon size={14} aria-hidden="true" />
            Sent to {agent.label}
          </span>
          <p className="text-[13px] text-slate-400">{demo.result}</p>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Sign-in controls (shared by the desktop panel and the mobile bar)   */
/* ------------------------------------------------------------------ */

function GoogleButton({ onSignIn, isSigningIn, className = "" }) {
  return (
    <button
      type="button"
      onClick={onSignIn}
      disabled={isSigningIn}
      className={`flex w-full cursor-pointer items-center justify-center gap-3 rounded-xl bg-white py-3 text-[15px] font-medium text-slate-900 shadow-sm transition-colors duration-150 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400 disabled:cursor-wait disabled:opacity-70 ${className}`}
    >
      {isSigningIn ? <InfinityLoader label="Signing in securely…" size="sm" className="text-slate-700" /> : <><FcGoogle size={20} aria-hidden="true" />Continue with Google</>}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Landing content                                                     */
/* ------------------------------------------------------------------ */

const STEPS = [
  { title: "Ask in plain language", body: "Type, dictate, drop in a PDF or attach a code file. No menus to learn." },
  { title: "Omnexa picks the specialist", body: "Clear-cut requests are routed by rules. Ambiguous ones go to a validated router. You can also choose the agent yourself." },
  { title: "Watch it work, then keep the result", body: "Replies stream live. Stop or regenerate any time, then download files, copy code or export the chat." },
];

const DETAILS = [
  {
    title: "Answers that show their sources",
    body: "Web answers carry numbered citations. Questions about your PDFs cite the exact page, so you can check every claim.",
  },
  {
    title: "Real documents, not just text",
    body: "Generate formatted PDFs and PowerPoint decks with bar, line, pie and doughnut charts. Charts only use data from your request, attachments or research. Figures are never invented.",
  },
  {
    title: "Research before it writes",
    body: "Ask for a PDF about a person or topic and Omnexa searches the web first, then lists its sources in the file. Generic requests skip the search.",
  },
];

function LandingContent() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-24 px-6 pt-8 pb-32 sm:px-10 sm:pt-10 lg:max-w-3xl lg:gap-32 lg:px-14 lg:pb-24 scrollbar-none [&::-webkit-scrollbar]:hidden">
      {/* Hero */}
      <section className="flex flex-col gap-10 pt-6 sm:pt-10" aria-labelledby="hero-title">
        <img src="/Name.png" alt="Omnexa AI" className="h-12 w-auto self-start sm:h-14" />

        <div className="flex flex-col gap-5">
          <h1 id="hero-title" className="font-display text-[2rem] leading-[1.12] font-semibold tracking-tight text-white sm:text-5xl">
            One chat box. Every specialist you need.
          </h1>
          <p className="max-w-xl text-base leading-relaxed text-slate-300 sm:text-lg">
            Search the web, question your PDFs, write code, draw diagrams and build slide decks. Omnexa sends each request to the agent that does it best.
          </p>
        </div>

        <RoutingDemo />

      </section>

      {/* Agents */}
      <section className="flex flex-col gap-8" aria-labelledby="agents-title">
        <div className="flex flex-col gap-3">
          <h2 id="agents-title" className="font-display text-2xl font-semibold text-white sm:text-3xl">
            Eight agents, one conversation
          </h2>
          <p className="max-w-xl text-slate-400">Leave it on Auto, or pick an agent when you already know what you want.</p>
        </div>

        <ul className="grid gap-x-10 sm:grid-cols-2">
          {AGENTS.filter((agent) => agent.id !== "auto").map(({ id, label, icon: Icon, hint }) => (
            <li key={id} className="flex items-start gap-4 border-t border-white/8 py-5">
              <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#7c5cff]/12 text-violet-300">
                <Icon size={18} aria-hidden="true" />
              </span>
              <div>
                <p className="font-medium text-white">{label}</p>
                <p className="mt-1 text-sm leading-relaxed text-slate-400">{hint}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* PDF Q&A showcase: the one place that gets a richer visual */}
      <section className="flex flex-col gap-8" aria-labelledby="pdf-title">
        <div className="flex flex-col gap-3">
          <h2 id="pdf-title" className="font-display text-2xl font-semibold text-white sm:text-3xl">
            Ask your documents, get the page number
          </h2>
          <p className="max-w-xl text-slate-400">
            Upload a PDF and ask anything. Answers come only from your files, and every one points back to the page it came from.
          </p>
        </div>

        <figure className="rounded-2xl border border-white/10 bg-[#10121a] p-5 sm:p-6" aria-label="Example PDF question and answer">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <FileText size={14} className="text-violet-300" aria-hidden="true" />
            annual-report.pdf
          </div>
          <p className="mt-4 ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-white/8 px-4 py-2.5 text-sm text-slate-100">
            How did revenue change compared with last year?
          </p>
          <p className="mt-4 max-w-[92%] text-sm leading-relaxed text-slate-200">
            Revenue grew in every region, with the largest increase in Asia-Pacific. The report attributes most of the growth to new enterprise contracts.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <span className="rounded-md bg-[#7c5cff]/15 px-2 py-1 text-xs text-violet-200 ring-1 ring-[#7c5cff]/30">annual-report.pdf · p. 12</span>
            <span className="rounded-md bg-[#7c5cff]/15 px-2 py-1 text-xs text-violet-200 ring-1 ring-[#7c5cff]/30">annual-report.pdf · p. 14</span>
          </div>
        </figure>
      </section>

      {/* How it works: a real sequence, so numbered */}
      <section className="flex flex-col gap-8" aria-labelledby="how-title">
        <h2 id="how-title" className="font-display text-2xl font-semibold text-white sm:text-3xl">
          How it works
        </h2>
        <ol className="flex flex-col">
          {STEPS.map((step, i) => (
            <li key={step.title} className="grid grid-cols-[2.25rem_1fr] gap-4 border-t border-white/8 py-6">
              <span className="flex size-9 items-center justify-center rounded-full bg-[#7c5cff]/15 text-sm font-semibold text-violet-200">{i + 1}</span>
              <div>
                <h3 className="font-medium text-white">{step.title}</h3>
                <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-slate-400">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Details */}
      <section className="flex flex-col gap-10" aria-labelledby="details-title">
        <h2 id="details-title" className="font-display text-2xl font-semibold text-white sm:text-3xl">
          Built to be checked
        </h2>
        <div className="flex flex-col gap-8">
          {DETAILS.map((item) => (
            <div key={item.title} className="max-w-xl border-l-2 border-[#7c5cff]/50 pl-5">
              <h3 className="font-medium text-white">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Privacy */}
      <section className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-[#10121a] p-6 sm:p-8" aria-labelledby="privacy-title">
        <div className="flex items-center gap-3">
          <ShieldCheck size={22} className="text-violet-300" aria-hidden="true" />
          <h2 id="privacy-title" className="font-display text-xl font-semibold text-white">
            Your files stay yours
          </h2>
        </div>
        <p className="max-w-xl text-sm leading-relaxed text-slate-400">
          Every read and delete on your documents is limited to your account and the conversation they belong to. Delete a conversation and its stored document data goes with it. Attached files are never sent to a search engine.
        </p>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

function LoginPage({ onSignIn, isSigningIn }) {
  return (
    <div className="relative h-dvh w-full overflow-y-auto bg-[#0d0f14] text-white lg:flex lg:overflow-hidden">
      {/* Left: scrollable landing content */}
      <main
        id="landing"
        tabIndex={-1}
        className="relative lg:h-full lg:w-[58%] lg:overflow-y-auto lg:overscroll-contain scrollbar-none [&::-webkit-scrollbar]:hidden"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-130 bg-[radial-gradient(60%_60%_at_30%_0%,rgba(124,92,255,0.22),transparent_70%)]"
        />
        <div className="relative">
          <LandingContent />
        </div>
      </main>

      {/* Right: fixed sign-in panel (desktop) */}
      <aside
        aria-label="Sign in"
        className="relative hidden items-center justify-center overflow-hidden border-l border-white/8 bg-[#0a0b10] px-10 lg:flex lg:h-full lg:w-[42%]"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-32 left-1/2 size-130 -translate-x-1/2 rounded-full bg-[#7c5cff]/20 blur-3xl"
        />
        <div className="relative flex w-full max-w-sm flex-col gap-8">
          <div className="flex flex-col items-center gap-5 text-center">
            <img src="/Logo.png" alt="" className="h-24 w-auto drop-shadow-[0_0_30px_rgba(124,92,255,0.55)]" />
            <div className="flex flex-col gap-2">
              <h2 className="font-display text-2xl font-semibold text-white">Welcome to Omnexa</h2>
              <p className="text-sm text-slate-400">Sign in to pick up your conversations, or start a new one.</p>
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <GoogleButton onSignIn={onSignIn} isSigningIn={isSigningIn} />
            <p className="flex items-center justify-center gap-2 text-xs text-slate-500">
              <Lock size={12} aria-hidden="true" />
              We only use your Google account to sign you in.
            </p>
          </div>

          <p className="text-center text-xs text-slate-500">One platform. Infinite intelligence.</p>
        </div>
      </aside>

      {/* Mobile and tablet: sticky sign-in bar */}
      <div className="sticky bottom-0 z-10 border-t border-white/10 bg-[#0a0b10]/92 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-md flex-col gap-2">
          <GoogleButton onSignIn={onSignIn} isSigningIn={isSigningIn} />
          <p className="text-center text-xs text-slate-500">We only use your Google account to sign you in.</p>
        </div>
      </div>
    </div>
  );
}

export default LoginPage;
