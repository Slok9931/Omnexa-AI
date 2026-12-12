import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useDispatch } from "react-redux";
import { getUsage } from "../features/usage";
import { setUsageOpen } from "../redux/uiSlice";
import { getAgent } from "../utils/agents";
import { toApiError } from "../utils/apiError";
import InfinityLoader from "./InfinityLoader";

const full = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const shortDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const AGENT_COLORS = ["#8b7cff", "#36cfc9", "#f6bd4b", "#f07e9b", "#5b9dff", "#a7d66d", "#c084fc", "#fb923c", "#94a3b8"];

/** Violet while there is room, amber when it is nearly gone, red when it is spent. */
const meterColor = (ratio) => (ratio >= 1 ? "bg-red-400" : ratio >= 0.8 ? "bg-amber-400" : "bg-[#7c5cff]");

function Stat({ label, value }) {
  return (
    <div className="rounded-xl border border-white/8 bg-white/3 px-4 py-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-semibold text-slate-100">{value}</p>
    </div>
  );
}

function UsageModal() {
  const dispatch = useDispatch();
  const closeRef = useRef(null);
  const [usage, setUsage] = useState(null);
  const [error, setError] = useState("");

  const close = () => dispatch(setUsageOpen(false));

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event) => event.key === "Escape" && dispatch(setUsageOpen(false));
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dispatch]);

  useEffect(() => {
    let cancelled = false;
    getUsage()
      .then((data) => !cancelled && setUsage(data))
      .catch((err) => !cancelled && setError(toApiError(err).message));
    return () => {
      cancelled = true;
    };
  }, []);

  const total30 = usage?.days.reduce((sum, day) => sum + day.tokens, 0) ?? 0;
  const turns30 = usage?.days.reduce((sum, day) => sum + day.turns, 0) ?? 0;
  const peak = Math.max(1, ...(usage?.days.map((day) => day.tokens) ?? [0]));
  const ratio = usage?.budget ? usage.today.tokens / usage.budget : 0;
  const agentTotal = usage?.byAgent.reduce((sum, row) => sum + row.tokens, 0) ?? 0;
  const agentPie = (() => {
    if (!usage?.byAgent.length || !agentTotal) return "conic-gradient(#343746 0% 100%)";
    let offset = 0;
    const slices = usage.byAgent.map((row, index) => {
      const start = offset;
      offset += (row.tokens / agentTotal) * 100;
      return `${AGENT_COLORS[index % AGENT_COLORS.length]} ${start}% ${offset}%`;
    });
    return `conic-gradient(${slices.join(", ")})`;
  })();

  return (
    <div role="presentation" onClick={close} className="fixed inset-0 z-80 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="usage-title"
        onClick={(event) => event.stopPropagation()}
        className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/8 bg-[#13151c] p-5 shadow-2xl scrollbar-none sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="usage-title" className="text-lg font-semibold text-slate-100">Usage</h2>
            <p className="mt-0.5 text-xs text-slate-500">Tokens your conversations have used with the AI models.</p>
          </div>
          <button ref={closeRef} type="button" aria-label="Close usage" onClick={close} className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-slate-100">
            <X size={18} />
          </button>
        </div>

        {!usage && !error && (
          <div className="flex justify-center py-16">
            <InfinityLoader label="Loading usage…" />
          </div>
        )}
        {error && <p role="alert" className="mt-6 rounded-xl bg-red-500/10 p-4 text-sm text-red-300">{error}</p>}

        {usage && (
          <div className="mt-6 flex flex-col gap-6">
            <section aria-label="Today" className="rounded-xl border border-white/8 bg-white/3 p-4">
              <p className="text-xs text-slate-500">Today</p>
              <p className="mt-1 text-3xl font-semibold tracking-tight text-slate-100">
                {full.format(usage.today.tokens)} <span className="text-base font-normal text-slate-400">tokens</span>
              </p>
              {usage.budget ? (
                <>
                  <div
                    role="progressbar"
                    aria-label="Share of today's allowance used"
                    aria-valuemin={0}
                    aria-valuemax={usage.budget}
                    aria-valuenow={Math.min(usage.today.tokens, usage.budget)}
                    className="mt-4 h-2 overflow-hidden rounded-full bg-white/8"
                  >
                    <div className={`h-full rounded-full ${meterColor(ratio)}`} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
                  </div>
                  <p className="mt-2 text-xs text-slate-400">
                    {ratio >= 1
                      ? "Daily allowance reached. "
                      : `${full.format(usage.budget - usage.today.tokens)} left of ${full.format(usage.budget)}. `}
                    Resets at {new Date(usage.resetsAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.
                  </p>
                </>
              ) : (
                <p className="mt-2 text-xs text-slate-400">No daily limit is set.</p>
              )}
            </section>

            <div className="grid grid-cols-3 gap-3">
              <Stat label="Turns today" value={full.format(usage.today.turns)} />
              <Stat label="Tokens, 30 days" value={compact.format(total30)} />
              <Stat label="Turns, 30 days" value={full.format(turns30)} />
            </div>

            <section aria-label="Last 30 days">
              <h3 className="text-sm font-medium text-slate-200">Last 30 days</h3>
              <div role="img" aria-label={`Daily tokens for the last 30 days. Busiest day: ${full.format(peak === 1 ? 0 : peak)} tokens.`} className="mt-3 flex h-28 items-end gap-0.5">
                {usage.days.map((day) => (
                  <div key={day.date} title={`${shortDate(day.date)}: ${full.format(day.tokens)} tokens, ${day.turns} turns`} className="flex h-full flex-1 items-end">
                    <div className={`w-full rounded-sm ${day.tokens ? "bg-[#7c5cff]" : "bg-white/8"}`} style={{ height: `${day.tokens ? Math.max(4, (day.tokens / peak) * 100) : 2}%` }} />
                  </div>
                ))}
              </div>
              <div className="mt-1.5 flex justify-between text-[11px] text-slate-500">
                <span>{shortDate(usage.days[0].date)}</span>
                <span>Today</span>
              </div>
            </section>

            <section aria-label="By agent" className="rounded-2xl border border-white/8 bg-linear-to-br from-white/4 to-white/15 p-4 sm:p-5">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-sm font-semibold text-slate-100">Usage by agent</h3>
                <span className="text-[11px] text-slate-500">Last 30 days</span>
              </div>
              {usage.byAgent.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">Nothing yet. Send a message and it will show up here.</p>
              ) : (
                <div className="mt-5 grid items-center gap-5 sm:grid-cols-[168px_minmax(0,1fr)] sm:gap-7">
                  <div className="flex justify-center">
                    <div
                      role="img"
                      aria-label={`Agent token usage: ${usage.byAgent.map((row) => `${getAgent(row.agent)?.label ?? row.agent}, ${full.format(row.tokens)} tokens`).join("; ")}`}
                      className="relative size-40 shrink-0 rounded-full p-3 shadow-[0_8px_32px_-16px_rgba(124,92,255,0.65)]"
                      style={{ background: agentPie }}
                    >
                      <div className="flex h-full w-full flex-col items-center justify-center rounded-full border border-white/8 bg-[#171923] shadow-inner">
                        <span className="text-[10px] font-medium uppercase tracking-[0.16em] text-slate-500">30d total</span>
                        <span className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-white">{compact.format(agentTotal)}</span>
                        <span className="text-[11px] text-slate-500">tokens</span>
                      </div>
                    </div>
                  </div>
                  <ul className="grid min-w-0 grid-cols-2 gap-2">
                    {usage.byAgent.map((row, index) => {
                      const agent = getAgent(row.agent);
                      const Icon = agent?.icon;
                      const color = AGENT_COLORS[index % AGENT_COLORS.length];
                      const share = agentTotal ? Math.round((row.tokens / agentTotal) * 100) : 0;
                      return (
                        <li key={row.agent} className="min-w-0 rounded-xl border border-white/6 bg-black/10 px-2.5 py-2.5 sm:px-3">
                          <div className="flex min-w-0 items-center gap-2">
                            {Icon && <span className="flex size-7 shrink-0 items-center justify-center rounded-lg" style={{ color, backgroundColor: `${color}1a` }}><Icon size={15} aria-hidden="true" /></span>}
                            <span className="truncate text-xs font-medium text-slate-200">{agent?.label ?? row.agent}</span>
                          </div>
                          <p className="mt-2 truncate text-sm font-semibold tabular-nums text-slate-100">
                            {full.format(row.tokens)} <span className="text-[10px] font-normal text-slate-500">tokens</span>
                          </p>
                          <p className="mt-0.5 truncate text-[10px] text-slate-500">
                            {share}% · {full.format(row.turns)} {row.turns === 1 ? "turn" : "turns"}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </section>

            <p className="text-xs leading-relaxed text-slate-500">
              Counts use the numbers the model provider reports, or an estimate when it reports none. Image generation, web search and PDF indexing are not included. A turn that uses several agents is listed under the last one.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export default UsageModal;
