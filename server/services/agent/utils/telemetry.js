import { randomUUID } from 'node:crypto';

/**
 * Developer metrics. One small record per finished turn, kept in a capped Redis
 * list. Records hold timings, token counts and outcomes only: never prompts,
 * answers or file contents.
 */
const TURNS_KEY = 'dev:turns';
const JUDGMENTS_KEY = 'dev:judgments';
const EVAL_KEY = 'dev:eval:routing';
const MAX_ITEMS = 2000;
const KEEP_SECONDS = 30 * 24 * 3600;
const DAY_MS = 86_400_000;
/** A reply this good or better counts as "good" on the 1 to 5 judge scale. */
const GOOD_SCORE = 4;

export const percentile = (values, p) => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
};
const mean = (values) => {
  const nums = values.filter(Number.isFinite);
  return nums.length ? nums.reduce((sum, n) => sum + n, 0) / nums.length : null;
};
const ratio = (part, whole) => (whole ? part / whole : null);
const agentLabel = (record) => record.agents?.join(' + ') || 'unknown';

/** USD per million tokens by model: `{"model-name":{"input":0.15,"output":0.6}}`. Bad input is ignored. */
export const parseModelPrices = (text, logger) => {
  if (!text?.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (error) {
    logger?.warn({ err: error }, 'MODEL_PRICES is not valid JSON, dollar estimates are off');
    return {};
  }
};

/** Did the agents the plan relied on actually hand something back? */
const missingDeliverable = (agents, result, answer) => {
  if (agents.some((a) => a === 'pdf' || a === 'ppt') && !result?.artifacts?.length) return true;
  if (agents.includes('image') && !result?.images?.length) return true;
  if (agents.includes('diagram') && !/```mermaid/i.test(answer)) return true;
  return false;
};

/**
 * completed:  finished, said something, and produced what the agent promises
 * incomplete: finished but a step failed or the promised file/image/diagram is missing
 * failed:     an error, or only the apology reply came back
 * aborted:    the user pressed stop
 */
export const classifyOutcome = ({ result, answer, aborted, error, failureReply }) => {
  if (aborted) return 'aborted';
  if (error || !answer?.trim() || answer === failureReply) return 'failed';
  const agents = result?.plan?.map((step) => step.agent) ?? [result?.agent];
  if (result?.halted || missingDeliverable(agents, result, answer)) return 'incomplete';
  return 'completed';
};

export const buildTurnRecord = ({
  turn,
  result,
  collector,
  status,
  startedAt,
  firstTokenAt,
  endedAt,
  plannedAgents,
  now = Date.now,
}) => {
  // When a turn crashes there is no result, but the router already announced its plan.
  const agents =
    result?.plan?.map((step) => step.agent) ??
    plannedAgents ??
    [result?.agent ?? turn.agent].filter(Boolean);
  const { input = 0, output = 0, calls = 0, estimated = 0, models = {} } = collector ?? {};
  return {
    id: randomUUID(),
    ts: now(),
    status,
    agents,
    via: result?.routeVia ?? (turn.agent && turn.agent !== 'auto' ? 'forced' : 'unknown'),
    regenerate: Boolean(turn.regenerate),
    hasDocuments: Boolean(turn.hasDocuments),
    latencyMs: Math.max(0, endedAt - startedAt),
    firstTokenMs: firstTokenAt ? Math.max(0, firstTokenAt - startedAt) : null,
    tokens: { input, output },
    llmCalls: calls,
    estimatedCalls: estimated,
    models: Object.entries(models).map(([model, usage]) => ({ model, ...usage })),
    sources: result?.sources?.length ?? 0,
    artifacts: result?.artifacts?.length ?? 0,
  };
};

const group = (items, keyOf) => {
  const map = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
};

const scoreStats = (scores) => ({
  judged: scores.length,
  average: mean(scores),
  goodRate: ratio(scores.filter((s) => s >= GOOD_SCORE).length, scores.length),
});

/** Turns the raw lists into the numbers the developer page shows. Pure, so it is easy to test. */
export const summarize = ({
  turns,
  judgments,
  evalRun,
  evalHistory = [],
  days,
  now,
  prices = {},
}) => {
  const from = now - days * DAY_MS;
  const inRange = turns.filter((t) => t.ts >= from);
  const counted = inRange.filter((t) => t.status !== 'aborted');
  const judged = judgments.filter((j) => j.ts >= from);
  const count = (status) => counted.filter((t) => t.status === status).length;
  const completed = count('completed');

  const byAgent = [...group(counted, agentLabel)].map(([agent, items]) => {
    const relevance = judged
      .filter((j) => j.agent === agent && j.relevance)
      .map((j) => j.relevance.score);
    return {
      agent,
      turns: items.length,
      successRate: ratio(items.filter((t) => t.status === 'completed').length, items.length),
      p50Ms: percentile(
        items.map((t) => t.latencyMs),
        50,
      ),
      p95Ms: percentile(
        items.map((t) => t.latencyMs),
        95,
      ),
      avgTokens: mean(items.map((t) => t.tokens.input + t.tokens.output)),
      relevance: mean(relevance),
    };
  });
  byAgent.sort((a, b) => b.turns - a.turns);

  const planned = counted.filter((t) => t.via !== 'forced');
  const via = Object.fromEntries(
    ['forced', 'rules', 'planner', 'fallback'].map((v) => [
      v,
      counted.filter((t) => t.via === v).length,
    ]),
  );

  const modelTotals = new Map();
  for (const turn of counted) {
    for (const m of turn.models ?? []) {
      const total = modelTotals.get(m.model) ?? { model: m.model, input: 0, output: 0, calls: 0 };
      total.input += m.input;
      total.output += m.output;
      total.calls += m.calls;
      modelTotals.set(m.model, total);
    }
  }
  const unpriced = [];
  let usd = 0;
  const byModel = [...modelTotals.values()].map((m) => {
    const price = prices[m.model];
    if (!price) {
      unpriced.push(m.model);
      return { ...m, usd: null };
    }
    const cost = (m.input * (price.input ?? 0) + m.output * (price.output ?? 0)) / 1e6;
    usd += cost;
    return { ...m, usd: cost };
  });
  const hasPrices = Object.keys(prices).length > 0;
  const inputTokens = counted.reduce((sum, t) => sum + t.tokens.input, 0);
  const outputTokens = counted.reduce((sum, t) => sum + t.tokens.output, 0);

  const dayList = Array.from({ length: Math.max(days, 2) }, (_, i) =>
    new Date(now - (Math.max(days, 2) - 1 - i) * DAY_MS).toISOString().slice(0, 10),
  );
  const daily = dayList.map((date) => {
    const items = counted.filter((t) => new Date(t.ts).toISOString().slice(0, 10) === date);
    return {
      date,
      turns: items.length,
      successRate: ratio(items.filter((t) => t.status === 'completed').length, items.length),
      p95Ms: percentile(
        items.map((t) => t.latencyMs),
        95,
      ),
      tokens: items.reduce((sum, t) => sum + t.tokens.input + t.tokens.output, 0),
    };
  });

  return {
    range: { days, from, to: now },
    turns: counted.length,
    taskSuccess: {
      rate: ratio(completed, counted.length),
      completed,
      incomplete: count('incomplete'),
      failed: count('failed'),
      aborted: inRange.length - counted.length,
    },
    toolSelection: {
      offline: evalRun
        ? {
            accuracy: evalRun.accuracy,
            firstAgentAccuracy: evalRun.firstAgentAccuracy,
            cases: evalRun.cases,
            ranAt: evalRun.ranAt,
          }
        : null,
      history: evalHistory,
      online: {
        via,
        plannerRate: ratio(via.planner, planned.length),
        fallbackRate: ratio(via.fallback, planned.length),
      },
    },
    relevance: scoreStats(judged.filter((j) => j.relevance).map((j) => j.relevance.score)),
    faithfulness: scoreStats(judged.filter((j) => j.faithfulness).map((j) => j.faithfulness.score)),
    latency: {
      meanMs: mean(counted.map((t) => t.latencyMs)),
      p50Ms: percentile(
        counted.map((t) => t.latencyMs),
        50,
      ),
      p95Ms: percentile(
        counted.map((t) => t.latencyMs),
        95,
      ),
      firstTokenP50Ms: percentile(
        counted.map((t) => t.firstTokenMs),
        50,
      ),
      firstTokenP95Ms: percentile(
        counted.map((t) => t.firstTokenMs),
        95,
      ),
    },
    cost: {
      inputTokens,
      outputTokens,
      avgTokensPerTurn: ratio(inputTokens + outputTokens, counted.length),
      avgCallsPerTurn: mean(counted.map((t) => t.llmCalls)),
      estimatedShare: ratio(
        counted.reduce((sum, t) => sum + t.estimatedCalls, 0),
        counted.reduce((sum, t) => sum + t.llmCalls, 0),
      ),
      byModel: byModel.sort((a, b) => b.input + b.output - (a.input + a.output)),
      estimatedUsd: hasPrices ? usd : null,
      usdPerTurn: hasPrices ? ratio(usd, counted.length) : null,
      unpricedModels: hasPrices ? unpriced : [],
      judgeTokens: judged.reduce(
        (sum, j) => sum + (j.tokens?.input ?? 0) + (j.tokens?.output ?? 0),
        0,
      ),
    },
    regenerateRate: ratio(counted.filter((t) => t.regenerate).length, counted.length),
    byAgent,
    daily,
  };
};

const parseAll = (rows) =>
  rows.flatMap((row) => {
    try {
      return [JSON.parse(row)];
    } catch {
      return [];
    }
  });

/** Redis-backed store. Reads and writes never throw: a metrics problem must not break a chat. */
export const createTelemetryStore = ({ redis, prices = {}, now = Date.now, logger }) => {
  const push = async (key, value) => {
    try {
      await redis.lpush(key, JSON.stringify(value));
      await redis.ltrim(key, 0, MAX_ITEMS - 1);
      await redis.expire(key, KEEP_SECONDS);
    } catch (error) {
      logger?.warn({ err: error, key }, 'could not record developer metrics');
    }
  };
  const readList = async (key, limit = -1) => {
    try {
      return parseAll(await redis.lrange(key, 0, limit));
    } catch (error) {
      logger?.warn({ err: error, key }, 'could not read developer metrics');
      return [];
    }
  };
  const readValue = async (key) => {
    try {
      const raw = await redis.get(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };

  return {
    recordTurn: (record) => push(TURNS_KEY, record),
    recordJudgment: (judgment) => push(JUDGMENTS_KEY, judgment),
    recent: (limit = 25) => readList(TURNS_KEY, limit - 1),
    saveEval: async (run) => {
      try {
        await redis.set(`${EVAL_KEY}:last`, JSON.stringify(run), 'EX', KEEP_SECONDS);
      } catch (error) {
        logger?.warn({ err: error }, 'could not save the routing check');
      }
      await push(`${EVAL_KEY}:history`, {
        ranAt: run.ranAt,
        accuracy: run.accuracy,
        cases: run.cases,
      });
    },
    lastEval: () => readValue(`${EVAL_KEY}:last`),
    summary: async ({ days = 7 } = {}) =>
      summarize({
        turns: await readList(TURNS_KEY),
        judgments: await readList(JUDGMENTS_KEY),
        evalRun: await readValue(`${EVAL_KEY}:last`),
        evalHistory: (await readList(`${EVAL_KEY}:history`, 9)).reverse(),
        days,
        now: now(),
        prices,
      }),
  };
};
