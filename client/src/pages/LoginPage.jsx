import { useEffect, useRef, useState } from "react";
import { FcGoogle } from "react-icons/fc";
import { FileText, Lock, Play, ShieldCheck } from "lucide-react";
import { AGENTS } from "../utils/agents";
import InfinityLoader from "../components/InfinityLoader";

const VIDEO_SRC = "/omnexa-promo.mp4";
const POSTER_SRC = "/omnexa-promo-poster.jpg";

/* ------------------------------------------------------------------ */
/* Sign-in button (used in the nav, hero, closing band and mobile bar) */
/* ------------------------------------------------------------------ */

function GoogleButton({ onSignIn, isSigningIn, className = "" }) {
  return (
    <button
      type="button"
      onClick={onSignIn}
      disabled={isSigningIn}
      className={`flex cursor-pointer items-center justify-center gap-3 rounded-xl bg-white px-6 py-3 text-[15px] font-medium text-slate-900 shadow-sm transition-colors duration-150 hover:bg-slate-100 disabled:cursor-wait disabled:opacity-70 ${className}`}
    >
      {isSigningIn ? (
        <InfinityLoader label="Signing in securely…" size="sm" className="text-slate-700" />
      ) : (
        <>
          <FcGoogle size={20} aria-hidden="true" />
          Continue with Google
        </>
      )}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Hero: the product itself. Pick a request, watch it get routed.      */
/* ------------------------------------------------------------------ */

const DEMOS = {
  chat: { prompt: "Explain how a database index speeds up a query", out: "A streamed, step-by-step explanation you can keep asking about.", tags: [] },
  coding: { prompt: "Build a Pomodoro timer with start, pause and reset", out: "A multi-file project with live preview and ZIP download.", tags: ["index.html", "style.css", "app.js"] },
  search: { prompt: "What are the biggest AI stories this week?", out: "A short answer built from the live web, with numbered sources.", tags: ["[1]", "[2]", "[3]"] },
  diagram: { prompt: "Draw a sequence diagram of an OAuth 2.0 login", out: "A Mermaid diagram rendered in the chat. Export it as SVG.", tags: ["Mermaid", "SVG"] },
  rag: { prompt: "What does the termination clause in my contract say?", out: "Answered only from your PDF, with the page it came from.", tags: ["contract.pdf · p. 12"] },
  pdf: { prompt: "Make a PDF study guide on the French Revolution", out: "A formatted document, hosted so you can download it.", tags: ["PDF", "Sources section"] },
  ppt: { prompt: "Make a 6-slide pitch deck for a language-learning app", out: "A PowerPoint deck with native, editable charts.", tags: ["6 slides", "PPTX"] },
  image: { prompt: "A neon city skyline at dusk, synthwave", out: "The model refines your prompt, then the picture appears in the chat.", tags: ["Image"] },
};
const DEMO_AGENTS = AGENTS.filter((a) => a.id !== "auto");

const TYPE_MS = 30;
const HOLD_MS = 3200;
const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function RoutingDemo() {
  const [index, setIndex] = useState(2);
  const [typed, setTyped] = useState(0);
  const [auto, setAuto] = useState(true);
  const [still] = useState(prefersReducedMotion);

  const agent = DEMO_AGENTS[index];
  const demo = DEMOS[agent.id];
  const done = still || typed >= demo.prompt.length;
  const Icon = agent.icon;

  useEffect(() => {
    if (still) return undefined;
    if (typed < demo.prompt.length) {
      const t = setTimeout(() => setTyped((n) => n + 1), TYPE_MS);
      return () => clearTimeout(t);
    }
    if (!auto) return undefined;
    const t = setTimeout(() => {
      setIndex((i) => (i + 1) % DEMO_AGENTS.length);
      setTyped(0);
    }, HOLD_MS);
    return () => clearTimeout(t);
  }, [typed, demo.prompt.length, still, auto]);

  const pick = (i) => {
    setAuto(false);
    setIndex(i);
    setTyped(0);
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0a0b10] shadow-[0_40px_90px_-40px_rgba(124,92,255,0.6)]" role="group" aria-label="Interactive example: Omnexa sends a request to the right agent">
      <div className="flex items-center gap-2 border-b border-white/8 px-4 py-2.5 text-xs text-slate-400">
        <span className="size-2 rounded-full bg-[#7c5cff]" aria-hidden="true" />
        Omnexa on Auto. Pick a request below.
      </div>

      <div className="min-h-56 px-5 py-5 sm:px-6">
        <p className="min-h-14 text-[15px] leading-relaxed text-slate-100 sm:text-base">
          {still ? demo.prompt : demo.prompt.slice(0, typed)}
          {!done && <span className="ml-0.5 inline-block h-4 w-px translate-y-0.5 bg-violet-300" aria-hidden="true" />}
        </p>
        <div className={`mt-4 flex flex-col gap-3 transition-all duration-300 motion-reduce:transition-none ${done ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0"}`} aria-live="polite">
          <span className="inline-flex w-fit items-center gap-2 rounded-full bg-[#7c5cff]/15 px-3 py-1 text-[13px] font-medium text-violet-200 ring-1 ring-[#7c5cff]/40">
            <Icon size={14} aria-hidden="true" />
            Sent to {agent.label}
          </span>
          <p className="max-w-md text-sm leading-relaxed text-slate-300">{demo.out}</p>
          {demo.tags.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {demo.tags.map((tag) => (
                <span key={tag} className="rounded-md bg-white/6 px-2 py-1 text-xs text-slate-300 ring-1 ring-white/10">
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 border-t border-white/8 bg-white/2 p-3">
        {DEMO_AGENTS.map((a, i) => {
          const ChipIcon = a.icon;
          const on = i === index;
          return (
            <button
              key={a.id}
              type="button"
              onClick={() => pick(i)}
              aria-pressed={on}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${on ? "bg-[#7c5cff] text-white" : "text-slate-400 hover:bg-white/8 hover:text-white"}`}
            >
              <ChipIcon size={13} aria-hidden="true" />
              {a.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Promo video with chapters that jump to each part                    */
/* ------------------------------------------------------------------ */

const CHAPTERS = [
  ["Meet Omnexa", 0],
  ["One box, the right agent", 6],
  ["Eight agents", 16],
  ["Chat with your PDFs", 24],
  ["Diagrams", 32],
  ["PDFs and decks", 42],
  ["Images", 48],
  ["Under the hood", 56],
  ["Everything else", 64],
];

function Tour() {
  const video = useRef(null);
  const [time, setTime] = useState(0);
  const [failed, setFailed] = useState(false);
  if (failed) return null;

  const current = CHAPTERS.reduce((acc, [, t], i) => (time >= t ? i : acc), 0);
  const jump = (t) => {
    const v = video.current;
    if (!v) return;
    v.currentTime = t;
    v.play().catch(() => {});
  };

  return (
    <section id="tour" className="mx-auto w-full max-w-6xl px-6 py-20 sm:px-10 lg:py-28" aria-labelledby="tour-title">
      <h2 id="tour-title" className="font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl">
        See it work in 75 seconds
      </h2>
      <div className="mt-10 grid gap-8 lg:grid-cols-[1fr_17rem]">
        <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-black">
          <video
            ref={video}
            src={VIDEO_SRC}
            poster={POSTER_SRC}
            controls
            playsInline
            preload="none"
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
            onError={() => setFailed(true)}
            className="aspect-video w-full"
          >
            Your browser cannot play this video.
          </video>
        </div>
        <ol className="flex flex-row gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0" aria-label="Video chapters">
          {CHAPTERS.map(([label, t], i) => (
            <li key={label} className="shrink-0">
              <button
                type="button"
                onClick={() => jump(t)}
                aria-current={i === current ? "true" : undefined}
                className={`flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors ${i === current ? "bg-[#7c5cff]/15 text-white" : "text-slate-400 hover:bg-white/6 hover:text-white"}`}
              >
                <Play size={12} className={i === current ? "text-violet-300" : "text-slate-600"} aria-hidden="true" />
                <span className="whitespace-nowrap lg:whitespace-normal">{label}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Content sections                                                    */
/* ------------------------------------------------------------------ */

const STEPS = [
  { title: "Ask in plain language", body: "Type, dictate, drop in a PDF or attach a code file. There are no menus to learn." },
  { title: "Omnexa picks the specialist", body: "Clear requests are routed by rules, unclear ones by a validated router. You can also choose the agent yourself." },
  { title: "Keep what it makes", body: "Replies stream live. Stop or regenerate any time, then download files, copy code or export the chat." },
];

const CHECKS = [
  { title: "Web answers cite their sources", body: "Every claim from the live web carries a numbered source you can open." },
  { title: "Your PDFs answer with page numbers", body: "Answers come only from your documents, so you can verify each one on the page." },
  { title: "Documents never invent data", body: "Charts in PDFs and decks use figures from your request, files or research. Nothing else." },
  { title: "Research happens before writing", body: "Ask for a PDF about a person and Omnexa searches first, then lists its sources in the file." },
];

function Citations() {
  return (
    <figure className="rounded-2xl border border-white/10 bg-[#10121a] p-5 sm:p-6" aria-label="Example PDF question and answer">
      <div className="flex items-center gap-2 text-xs text-slate-400">
        <FileText size={14} className="text-violet-300" aria-hidden="true" />
        annual-report.pdf
      </div>
      <p className="mt-4 ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-white/8 px-4 py-2.5 text-sm text-slate-100">How did revenue change compared with last year?</p>
      <p className="mt-4 max-w-[92%] text-sm leading-relaxed text-slate-200">
        Revenue grew in every region, with the largest increase in Asia-Pacific. The report attributes most of the growth to new enterprise contracts.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {["p. 12", "p. 14"].map((p) => (
          <span key={p} className="rounded-md bg-[#7c5cff]/15 px-2 py-1 text-xs text-violet-200 ring-1 ring-[#7c5cff]/30">
            annual-report.pdf · {p}
          </span>
        ))}
      </div>
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

function LoginPage({ onSignIn, isSigningIn }) {
  const signIn = { onSignIn, isSigningIn };
  return (
    <div className="relative h-dvh w-full scroll-smooth overflow-y-auto bg-[#0d0f14] text-white motion-reduce:scroll-auto">
      <header className="sticky top-0 z-20 border-b border-white/8 bg-[#0d0f14]/85 backdrop-blur">
        <nav className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3 sm:px-10" aria-label="Main">
          <div className="flex gap-2">
            <img src="/Logo.png" alt="Omnexa AI" className="h-8 w-auto" />
            <img src="/Name.png" alt="Omnexa AI" className="h-8 w-auto" />
          </div>
          <div className="flex items-center gap-1 text-sm text-slate-300 sm:gap-3">
            <a href="#tour" className="hidden rounded-lg px-3 py-2 hover:text-white sm:block">Video tour</a>
            <a href="#checks" className="hidden rounded-lg px-3 py-2 hover:text-white sm:block">Sources</a>
            <a href="#how" className="hidden rounded-lg px-3 py-2 hover:text-white sm:block">How it works</a>
            <a href="/docs" className="hidden rounded-lg px-3 py-2 hover:text-white sm:block">System docs</a>
            <button type="button" onClick={onSignIn} disabled={isSigningIn} className="cursor-pointer rounded-lg bg-white/10 px-4 py-2 font-medium text-white ring-1 ring-white/15 transition-colors hover:bg-white/16 disabled:cursor-wait disabled:opacity-60">
              Sign in
            </button>
          </div>
        </nav>
      </header>

      <main id="landing" tabIndex={-1} className="relative">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-136 bg-[radial-gradient(55%_70%_at_20%_0%,rgba(124,92,255,0.22),transparent_70%)]" />

        {/* Hero */}
        <section className="relative mx-auto grid w-full max-w-6xl items-center gap-12 px-6 pt-14 pb-20 sm:px-10 lg:grid-cols-[1fr_1.05fr] lg:gap-14 lg:pt-24 lg:pb-28" aria-labelledby="hero-title">
          <div className="flex flex-col gap-6">
            <h1 id="hero-title" className="font-display text-[2.4rem] leading-[1.08] font-semibold tracking-tight text-white sm:text-5xl lg:text-[3.4rem]">
              One chat box. Every specialist you need.
            </h1>
            <p className="max-w-md text-base leading-relaxed text-slate-300 sm:text-lg">
              Search the web, question your PDFs, write code, draw diagrams and build slide decks. Omnexa sends each request to the agent that does it best.
            </p>
            <div className="mt-2 flex flex-col items-start gap-3 sm:flex-row sm:items-center">
              <GoogleButton {...signIn} className="w-full sm:w-auto" />
              <a href="#tour" className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-[15px] font-medium text-slate-200 ring-1 ring-white/15 transition-colors hover:bg-white/8">
                <Play size={14} aria-hidden="true" />
                Watch the video
              </a>
            </div>
            <p className="flex items-center gap-2 text-xs text-slate-500">
              <Lock size={12} aria-hidden="true" />
              We only use your Google account to sign you in.
            </p>
          </div>
          <RoutingDemo />
        </section>

        <Tour />

        {/* Sources and checks */}
        <section id="checks" className="mx-auto grid w-full max-w-6xl gap-12 px-6 py-20 sm:px-10 lg:grid-cols-2 lg:py-28" aria-labelledby="checks-title">
          <div className="flex flex-col gap-8">
            <h2 id="checks-title" className="font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl">
              Built so you can check the answer
            </h2>
            <dl className="flex flex-col gap-6">
              {CHECKS.map((c) => (
                <div key={c.title} className="border-l-2 border-[#7c5cff]/50 pl-5">
                  <dt className="font-medium text-white">{c.title}</dt>
                  <dd className="mt-1.5 max-w-md text-sm leading-relaxed text-slate-400">{c.body}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="lg:pt-16">
            <Citations />
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="mx-auto w-full max-w-6xl px-6 py-20 sm:px-10 lg:py-28" aria-labelledby="how-title">
          <h2 id="how-title" className="font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl">
            How it works
          </h2>
          <ol className="mt-10 grid gap-8 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="border-t border-white/12 pt-5">
                <span className="flex size-8 items-center justify-center rounded-full bg-[#7c5cff]/15 text-sm font-semibold text-violet-200">{i + 1}</span>
                <h3 className="mt-4 font-medium text-white">{s.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Closing */}
        <section className="mx-auto w-full max-w-6xl px-6 pb-32 sm:px-10 lg:pb-24" aria-labelledby="cta-title">
          <div className="flex flex-col items-start justify-between gap-8 rounded-2xl border border-white/10 bg-[#10121a] p-8 sm:p-10 lg:flex-row lg:items-center">
            <div className="flex max-w-lg flex-col gap-3">
              <h2 id="cta-title" className="font-display text-2xl font-semibold text-white sm:text-3xl">
                Start your first conversation
              </h2>
              <p className="flex items-start gap-2 text-sm leading-relaxed text-slate-400">
                <ShieldCheck size={18} className="mt-0.5 shrink-0 text-violet-300" aria-hidden="true" />
                Your documents are only readable from your account. Delete a conversation and its stored document data goes with it.
              </p>
            </div>
            <GoogleButton {...signIn} className="w-full lg:w-auto" />
          </div>
          <p className="mt-10 text-center text-xs text-slate-500">Omnexa AI. One platform. Infinite intelligence.</p>
        </section>
      </main>

      {/* Mobile and tablet: sticky sign-in bar */}
      <div className="sticky bottom-0 z-10 border-t border-white/10 bg-[#0a0b10]/92 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
        <div className="mx-auto max-w-md">
          <GoogleButton {...signIn} className="w-full" />
        </div>
      </div>
    </div>
  );
}

export default LoginPage;
