import { useEffect, useRef, useState } from "react";
import { Play, RefreshCw, X } from "lucide-react";
import { useDispatch } from "react-redux";
import {
  getDevSummary,
  getDevTurns,
  getRoutingEval,
  runRoutingEval,
} from "../features/developer";
import { setDeveloperOpen } from "../redux/uiSlice";
import { getAgent } from "../utils/agents";
import { toApiError } from "../utils/apiError";
import InfinityLoader from "./InfinityLoader";

const RANGES = [
  { days: 1, label: "24 hours" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
];

const full = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const DASH = "–";

const pct = (v) => (v == null ? DASH : `${Math.round(v * 100)}%`);
const ms = (v) =>
  v == null
    ? DASH
    : v < 1000
      ? `${Math.round(v)} ms`
      : `${(v / 1000).toFixed(1)} s`;
const tokens = (v) => (v == null ? DASH : compact.format(Math.round(v)));
const score = (v) => (v == null ? DASH : `${v.toFixed(1)} / 5`);
const usd = (v) =>
  v == null ? DASH : `$${v < 0.01 ? v.toFixed(4) : v.toFixed(2)}`;
const names = (agents) =>
  agents?.length
    ? agents.map((id) => getAgent(id)?.label ?? id).join(" + ")
    : DASH;
const agentName = (label) =>
  label
    .split(" + ")
    .map((id) => getAgent(id)?.label ?? id)
    .join(" + ");
const when = (ts) =>
  new Date(ts).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

const VIA = {
  forced: "You chose",
  rules: "Rules",
  planner: "Planner",
  fallback: "Fallback",
  unknown: DASH,
};
const STATUS = {
  completed: "bg-emerald-400/10 text-emerald-300",
  incomplete: "bg-amber-400/10 text-amber-300",
  failed: "bg-red-400/10 text-red-300",
  aborted: "bg-white/8 text-slate-400",
};
const tone = (rate, good = 0.9, ok = 0.75) =>
  rate == null
    ? "text-slate-100"
    : rate >= good
      ? "text-emerald-300"
      : rate >= ok
        ? "text-amber-300"
        : "text-red-300";

const DEFINITIONS = [
  [
    "Task success rate",
    "Share of finished turns that completed. A turn counts as completed when it ended without an error, said something, and delivered what its agent promises: a PDF or deck file, an image, or a Mermaid diagram. Turns you stop yourself are left out.",
  ],
  [
    "Tool selection accuracy",
    "In Omnexa the tool is the agent the router picks. The routing check sends labelled prompts through the real router and scores an exact match on the agents and their order. It only measures prompts someone has labelled, and it uses live planner calls. The live numbers below it show how often the planner was needed and how often routing fell back.",
  ],
  [
    "Answer relevance",
    "A judge model grades a sample of real answers from 1 to 5 on whether they address the question. The sample rate is JUDGE_SAMPLE_RATE. Scores come from a model, so treat them as a trend, not a verdict.",
  ],
  [
    "Faithfulness",
    "The same judge, but only for answers built from retrieved text (PDF excerpts or web results). It checks whether the answer is supported by that text.",
  ],
  [
    "Latency",
    "Time from the start of a turn until the answer is saved, including every step of a multi-agent plan. First token is the time until the first streamed text appeared.",
  ],
  [
    "Cost",
    "Tokens reported by the model provider, or estimated from text length when none are reported. Dollar figures need MODEL_PRICES. Judge calls are counted separately.",
  ],
];

function Card({ title, value, valueClass = "text-slate-100", children }) {
  return (
    <section
      aria-label={title}
      className="min-w-0 rounded-2xl border border-white/8 bg-white/3 p-5"
    >
      <h3 className="text-sm font-medium text-slate-400">{title}</h3>
      <p className={`mt-2 text-3xl font-semibold tracking-tight ${valueClass}`}>
        {value}
      </p>
      <div className="mt-3 space-y-1 text-xs leading-relaxed text-slate-400">
        {children}
      </div>
    </section>
  );
}

function Panel({ title, note, action, children }) {
  return (
    <section className="min-w-0 rounded-2xl border border-white/8 bg-white/3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-slate-200">{title}</h3>
          {note && (
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-400">
              {note}
            </p>
          )}
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Table({ head, rows, empty, minWidth = "34rem" }) {
  if (!rows.length) return <p className="text-sm text-slate-400">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table style={{ minWidth }} className="w-full text-left text-sm">
        <thead>
          <tr className="text-xs text-slate-400">
            {head.map((label) => (
              <th key={label} scope="col" className="pb-2 pr-4 font-medium">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/6 text-slate-300">
          {rows.map((cells, i) => (
            <tr key={i}>
              {cells.map((cell, j) => (
                <td key={j} className="py-2 pr-4 align-top">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Bars({ items, valueOf, label, format }) {
  const peak = Math.max(1, ...items.map(valueOf).map((v) => v ?? 0));
  return (
    <figure>
      <figcaption className="text-xs text-slate-400">{label}</figcaption>
      <div
        role="img"
        aria-label={`${label}, by day`}
        className="mt-2 flex h-20 items-end gap-0.5"
      >
        {items.map((item) => {
          const v = valueOf(item);
          return (
            <div
              key={item.date}
              title={`${item.date}: ${format(v)}`}
              className="flex h-full flex-1 items-end"
            >
              <div
                className={`w-full rounded-sm ${v ? "bg-[#7c5cff]" : "bg-white/8"}`}
                style={{ height: `${v ? Math.max(4, (v / peak) * 100) : 2}%` }}
              />
            </div>
          );
        })}
      </div>
    </figure>
  );
}

function DeveloperPage() {
  const dispatch = useDispatch();
  const closeRef = useRef(null);
  const [days, setDays] = useState(7);
  const [reload, setReload] = useState(0);
  const [data, setData] = useState({ key: null });
  const [ran, setRan] = useState(null);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState("");

  const key = `${days}:${reload}`;
  const loading = data.key !== key;
  const close = () => dispatch(setDeveloperOpen(false));

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event) =>
      event.key === "Escape" && dispatch(setDeveloperOpen(false));
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dispatch]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getDevSummary(days), getDevTurns(25), getRoutingEval()])
      .then(
        ([summary, turns, check]) =>
          !cancelled &&
          setData({
            key,
            summary,
            turns,
            evalRun: check.run,
            evalCases: check.cases,
          }),
      )
      .catch(
        (error) => !cancelled && setData({ key, error: toApiError(error) }),
      );
    return () => {
      cancelled = true;
    };
  }, [key, days]);

  const runCheck = async () => {
    setRunning(true);
    setRunError("");
    try {
      const result = await runRoutingEval();
      setRan(result.run);
      setReload((n) => n + 1);
    } catch (error) {
      setRunError(toApiError(error).message);
    } finally {
      setRunning(false);
    }
  };

  const { summary: s, turns = [], error } = data;
  const check = ran ?? data.evalRun;
  const ready = !loading && s;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="dev-title"
      className="fixed inset-0 z-[80] overflow-y-auto bg-[#0d0f14] text-slate-200"
    >
      <header className="sticky top-0 z-10 border-b border-white/8 bg-[#0d0f14]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div>
            <h2 id="dev-title" className="text-lg font-semibold text-slate-100">
              Developer
            </h2>
            <p className="text-xs text-slate-400">
              {ready
                ? `${full.format(s.turns)} turns in the last ${RANGES.find((r) => r.days === days).label}`
                : "How the agents are doing"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label="Time range"
              className="flex rounded-lg border border-white/10 p-0.5"
            >
              {RANGES.map((range) => (
                <button
                  key={range.days}
                  type="button"
                  aria-pressed={days === range.days}
                  onClick={() => setDays(range.days)}
                  className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${days === range.days ? "bg-[#7c5cff] text-white" : "text-slate-400 hover:text-white"}`}
                >
                  {range.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              aria-label="Refresh"
              title="Refresh"
              onClick={() => setReload((n) => n + 1)}
              className="cursor-pointer rounded-lg p-2 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
            >
              <RefreshCw
                size={16}
                className={
                  loading ? "animate-spin motion-reduce:animate-none" : ""
                }
              />
            </button>
            <button
              ref={closeRef}
              type="button"
              aria-label="Close developer page"
              onClick={close}
              className="cursor-pointer rounded-lg p-2 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X size={18} />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6">
        {loading && !error && (
          <div className="flex justify-center py-24">
            <InfinityLoader label="Loading metrics…" />
          </div>
        )}
        {!loading && error && (
          <p
            role="alert"
            className="rounded-xl bg-red-500/10 p-4 text-sm text-red-300"
          >
            {error.status === 403
              ? "This account does not have developer access."
              : error.message}
          </p>
        )}

        {ready && (
          <>
            {s.turns === 0 && (
              <p className="rounded-xl border border-white/8 bg-white/3 p-4 text-sm text-slate-400">
                No turns recorded in this range yet. Send a few messages, then
                refresh. Turns from before this page existed are not included.
              </p>
            )}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Card
                title="Task success rate"
                value={pct(s.taskSuccess.rate)}
                valueClass={tone(s.taskSuccess.rate)}
              >
                <p>
                  {s.taskSuccess.completed} completed ·{" "}
                  {s.taskSuccess.incomplete} incomplete · {s.taskSuccess.failed}{" "}
                  failed
                </p>
                <p>
                  {s.taskSuccess.aborted} stopped by the user (not counted) ·{" "}
                  {pct(s.regenerateRate)} regenerated
                </p>
              </Card>
              <Card
                title="Tool selection accuracy"
                value={pct(s.toolSelection.offline?.accuracy)}
                valueClass={tone(s.toolSelection.offline?.accuracy)}
              >
                <p>
                  {s.toolSelection.offline
                    ? `Routing check on ${s.toolSelection.offline.cases} labelled prompts, first agent right ${pct(s.toolSelection.offline.firstAgentAccuracy)}`
                    : "Routing check not run yet. Run it below."}
                </p>
                <p>
                  Live: planner needed on{" "}
                  {pct(s.toolSelection.online.plannerRate)} of auto turns,
                  fallback on {pct(s.toolSelection.online.fallbackRate)}
                </p>
              </Card>
              <Card title="Answer relevance" value={score(s.relevance.average)}>
                <p>{pct(s.relevance.goodRate)} rated 4 or 5</p>
                <p>{s.relevance.judged} answers graded by the judge model</p>
              </Card>
              <Card title="Faithfulness" value={score(s.faithfulness.average)}>
                <p>{pct(s.faithfulness.goodRate)} rated 4 or 5</p>
                <p>
                  {s.faithfulness.judged} PDF and web answers graded against
                  their sources
                </p>
              </Card>
              <Card title="Latency" value={ms(s.latency.p50Ms)}>
                <p>Median per turn. Slowest 5%: {ms(s.latency.p95Ms)}</p>
                <p>
                  First token: {ms(s.latency.firstTokenP50Ms)} median,{" "}
                  {ms(s.latency.firstTokenP95Ms)} slowest 5%
                </p>
              </Card>
              <Card
                title="Cost per turn"
                value={
                  s.cost.usdPerTurn != null
                    ? usd(s.cost.usdPerTurn)
                    : `${tokens(s.cost.avgTokensPerTurn)} tokens`
                }
              >
                <p>
                  {s.cost.usdPerTurn != null
                    ? `${tokens(s.cost.avgTokensPerTurn)} tokens`
                    : "Set MODEL_PRICES on the agent service for dollars"}{" "}
                  ·{" "}
                  {s.cost.avgCallsPerTurn == null
                    ? DASH
                    : s.cost.avgCallsPerTurn.toFixed(1)}{" "}
                  model calls
                </p>
                <p>
                  {tokens(s.cost.inputTokens)} in, {tokens(s.cost.outputTokens)}{" "}
                  out
                  {s.cost.estimatedUsd != null
                    ? ` · ${usd(s.cost.estimatedUsd)} total`
                    : ""}
                  {s.cost.judgeTokens
                    ? ` · ${tokens(s.cost.judgeTokens)} judge tokens`
                    : ""}
                </p>
              </Card>
            </div>

            <Panel
              title="By agent"
              note="Agents that worked together on one request are listed as one row."
            >
              <Table
                empty="No turns yet."
                head={[
                  "Agent",
                  "Turns",
                  "Success",
                  "Median",
                  "Slowest 5%",
                  "Avg tokens",
                  "Relevance",
                ]}
                rows={s.byAgent.map((a) => [
                  agentName(a.agent),
                  a.turns,
                  <span key="s" className={tone(a.successRate)}>
                    {pct(a.successRate)}
                  </span>,
                  ms(a.p50Ms),
                  ms(a.p95Ms),
                  tokens(a.avgTokens),
                  score(a.relevance),
                ])}
              />
            </Panel>

            <Panel
              title="Routing check"
              note="Sends labelled prompts through the real router and compares the agents it picks with the ones you expect. Prompts the rules settle cost nothing; the rest use planner calls, so it waits a few seconds between runs."
              action={
                <button
                  type="button"
                  onClick={runCheck}
                  disabled={running}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#7c5cff] px-3.5 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
                >
                  <Play size={14} aria-hidden="true" />
                  {running
                    ? "Running…"
                    : `Run on ${data.evalCases ?? "all"} prompts`}
                </button>
              }
            >
              {runError && (
                <p
                  role="alert"
                  className="mb-3 rounded-lg bg-red-500/10 p-3 text-sm text-red-300"
                >
                  {runError}
                </p>
              )}
              {!check ? (
                <p className="text-sm text-slate-400">Not run yet.</p>
              ) : (
                <div className="flex flex-col gap-5">
                  <p className="text-sm text-slate-400">
                    <span
                      className={`text-xl font-semibold ${tone(check.accuracy)}`}
                    >
                      {pct(check.accuracy)}
                    </span>{" "}
                    exact match on {check.cases} prompts · first agent right{" "}
                    {pct(check.firstAgentAccuracy)} · {when(check.ranAt)} ·{" "}
                    {ms(check.durationMs)}
                  </p>
                  <Table
                    empty=""
                    minWidth="18rem"
                    head={["Expected agent", "Prompts", "Correct"]}
                    rows={check.byExpected.map((row) => [
                      agentName(row.agent),
                      row.cases,
                      <span key="a" className={tone(row.accuracy, 1, 0.8)}>
                        {pct(row.accuracy)}
                      </span>,
                    ])}
                  />
                  {check.failures.length > 0 && (
                    <div>
                      <h4 className="mb-2 text-sm font-medium text-slate-200">
                        Misses ({check.failures.length})
                      </h4>
                      <Table
                        empty=""
                        head={["Prompt", "Expected", "Got", "Decided by"]}
                        rows={check.failures.map((f) => [
                          f.prompt,
                          names(f.expected),
                          names(f.actual),
                          VIA[f.via] ?? f.via,
                        ])}
                      />
                      <p className="mt-2 text-xs text-slate-400">
                        If a miss looks fair to you, the label may be wrong.
                        Edit it in server/services/agent/eval/routingCases.js.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </Panel>

            <div className="grid gap-6 lg:grid-cols-2">
              <Panel title="Per day" note="UTC days, oldest first.">
                <div className="flex flex-col gap-5">
                  <Bars
                    items={s.daily}
                    label="Turns"
                    valueOf={(d) => d.turns}
                    format={(v) => `${v ?? 0} turns`}
                  />
                  <Bars
                    items={s.daily}
                    label="Tokens"
                    valueOf={(d) => d.tokens}
                    format={(v) => `${full.format(v ?? 0)} tokens`}
                  />
                  <Bars
                    items={s.daily}
                    label="Slowest 5% latency"
                    valueOf={(d) => d.p95Ms}
                    format={ms}
                  />
                  <div className="-mt-3 flex justify-between text-[11px] text-slate-400">
                    <span>{s.daily[0].date}</span>
                    <span>Today</span>
                  </div>
                </div>
              </Panel>
              <Panel
                title="By model"
                note={
                  s.cost.unpricedModels.length
                    ? `No price set for: ${s.cost.unpricedModels.join(", ")}`
                    : undefined
                }
              >
                <Table
                  empty="No model calls yet."
                  minWidth="20rem"
                  head={["Model", "Calls", "In", "Out", "Cost"]}
                  rows={s.cost.byModel.map((m) => [
                    <span key="m" className="break-all">
                      {m.model}
                    </span>,
                    m.calls,
                    tokens(m.input),
                    tokens(m.output),
                    usd(m.usd),
                  ])}
                />
              </Panel>
            </div>

            <Panel
              title="Recent turns"
              note="Timings, agents and token counts only. Message text is never stored here."
            >
              <Table
                empty="Nothing recorded yet."
                head={[
                  "When",
                  "Agent",
                  "Routed by",
                  "Result",
                  "Time",
                  "First token",
                  "Tokens",
                ]}
                rows={turns.map((t) => [
                  when(t.ts),
                  names(t.agents),
                  VIA[t.via] ?? t.via,
                  <span
                    key="r"
                    className={`rounded-full px-2 py-0.5 text-xs ${STATUS[t.status] ?? ""}`}
                  >
                    {t.status}
                  </span>,
                  ms(t.latencyMs),
                  ms(t.firstTokenMs),
                  full.format(t.tokens.input + t.tokens.output),
                ])}
              />
            </Panel>

            <details className="rounded-2xl border border-white/8 bg-white/3 p-5">
              <summary className="cursor-pointer text-sm font-medium text-slate-200">
                How each number is measured
              </summary>
              <dl className="mt-4 space-y-4">
                {DEFINITIONS.map(([term, text]) => (
                  <div key={term}>
                    <dt className="text-sm font-medium text-slate-300">
                      {term}
                    </dt>
                    <dd className="mt-1 text-xs leading-relaxed text-slate-400">
                      {text}
                    </dd>
                  </div>
                ))}
              </dl>
            </details>
          </>
        )}
      </main>
    </div>
  );
}

export default DeveloperPage;
