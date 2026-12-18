import { AsyncLocalStorage } from 'node:async_hooks';
import { BaseCallbackHandler } from '@langchain/core/callbacks/base';

/**
 * Token metering.
 *
 * Every model call ends in a LangChain callback. That callback does not know
 * who the call is for, so each turn runs inside an AsyncLocalStorage scope that
 * holds a collector; the callback adds to whichever collector is current. When
 * the turn ends, its totals are written once to Redis (see createUsageStore).
 */
const scope = new AsyncLocalStorage();

const CHARS_PER_TOKEN = 4;
const KEEP_DAYS = 40;
const DAY_MS = 86_400_000;

export const createCollector = () => ({ input: 0, output: 0, calls: 0, estimated: 0, models: {} });

/** Runs `fn` so that every model call inside it is counted into `collector`. */
export const runWithUsage = (collector, fn) => scope.run(collector, fn);

const toCount = (value) => (Number.isFinite(value) && value > 0 ? Math.round(value) : 0);

/** Token counts the provider reported, or null when it reported none. */
export const reportedUsage = (result) => {
  const meta = result?.generations?.[0]?.[0]?.message?.usage_metadata;
  if (meta) return { input: toCount(meta.input_tokens), output: toCount(meta.output_tokens) };
  const legacy = result?.llmOutput?.tokenUsage ?? result?.llmOutput?.estimatedTokenUsage;
  if (legacy) {
    return { input: toCount(legacy.promptTokens), output: toCount(legacy.completionTokens) };
  }
  return null;
};

const promptChars = (prompts) => JSON.stringify(prompts ?? '').length;

export class UsageCallback extends BaseCallbackHandler {
  name = 'omnexa-usage';
  // Wait for the handler so the numbers are in before the turn is recorded.
  awaitHandlers = true;
  #calls = new Map();

  #remember(llm, input, runId, metadata) {
    const model = metadata?.ls_model_name ?? llm?.kwargs?.model ?? llm?.id?.at(-1) ?? 'unknown';
    this.#calls.set(runId, { chars: promptChars(input), model: String(model) });
  }

  handleLLMStart(llm, prompts, runId, _parent, _extra, _tags, metadata) {
    this.#remember(llm, prompts, runId, metadata);
  }

  handleChatModelStart(llm, messages, runId, _parent, _extra, _tags, metadata) {
    this.#remember(llm, messages, runId, metadata);
  }

  handleLLMEnd(result, runId) {
    const collector = scope.getStore();
    const { chars = 0, model = 'unknown' } = this.#calls.get(runId) ?? {};
    this.#calls.delete(runId);
    if (!collector) return;

    let usage = reportedUsage(result);
    collector.calls += 1;
    if (!usage || usage.input + usage.output === 0) {
      // No numbers from the provider (often the case when streaming): estimate from text length.
      const written = (result?.generations ?? [])
        .flat()
        .map((generation) => generation?.text ?? '')
        .join('').length;
      usage = {
        input: Math.ceil(chars / CHARS_PER_TOKEN),
        output: Math.ceil(written / CHARS_PER_TOKEN),
      };
      collector.estimated += 1;
    }
    collector.input += usage.input;
    collector.output += usage.output;
    const perModel = (collector.models[model] ??= { input: 0, output: 0, calls: 0 });
    perModel.input += usage.input;
    perModel.output += usage.output;
    perModel.calls += 1;
  }

  handleLLMError(_error, runId) {
    this.#calls.delete(runId);
  }
}

export const usageCallback = new UsageCallback();

/**
 * Counts tokens for a call that does not go through a LangChain model, such as a provider building a
 * file in its own sandbox. Adds to whichever turn is running, like the callback does.
 */
export const addUsage = ({ input = 0, output = 0, model = 'unknown' } = {}) => {
  const collector = scope.getStore();
  if (!collector) return;
  const used = { input: toCount(input), output: toCount(output) };
  collector.calls += 1;
  collector.input += used.input;
  collector.output += used.output;
  const perModel = (collector.models[String(model)] ??= { input: 0, output: 0, calls: 0 });
  perModel.input += used.input;
  perModel.output += used.output;
  perModel.calls += 1;
};

const dayOf = (date) => date.toISOString().slice(0, 10);
const nextMidnight = (date) => new Date(Math.floor(date.getTime() / DAY_MS + 1) * DAY_MS);

/**
 * Per-user daily counters in Redis: one hash per UTC day.
 *   in, out, turns, a:<agent>:tokens, a:<agent>:turns
 * Redis problems never block a chat: reads fall back to zero, writes are logged.
 */
export const createUsageStore = ({ redis, dailyBudget = 0, now = () => new Date(), logger }) => {
  const key = (userId, date) => `usage:${userId}:${date}`;

  const readDay = async (userId, date) => {
    const raw = await redis.hgetall(key(userId, date));
    const num = (field) => Number(raw?.[field]) || 0;
    const agents = {};
    for (const [field, value] of Object.entries(raw ?? {})) {
      const match = /^a:(.+):(tokens|turns)$/.exec(field);
      if (match) (agents[match[1]] ??= { tokens: 0, turns: 0 })[match[2]] = Number(value) || 0;
    }
    return { date, input: num('in'), output: num('out'), turns: num('turns'), agents };
  };

  const record = async (userId, { agent, input = 0, output = 0, turn = false }) => {
    if (!userId || input + output + (turn ? 1 : 0) === 0) return;
    const day = key(userId, dayOf(now()));
    const name = agent || 'unknown';
    try {
      await Promise.all([
        redis.hincrby(day, 'in', input),
        redis.hincrby(day, 'out', output),
        redis.hincrby(day, `a:${name}:tokens`, input + output),
        ...(turn ? [redis.hincrby(day, 'turns', 1), redis.hincrby(day, `a:${name}:turns`, 1)] : []),
      ]);
      await redis.expire(day, KEEP_DAYS * 24 * 3600);
    } catch (error) {
      logger?.warn({ err: error }, 'could not record token usage');
    }
  };

  /** Tokens used today and whether the daily allowance (0 = unlimited) is spent. */
  const check = async (userId) => {
    const resetsAt = nextMidnight(now()).toISOString();
    if (!dailyBudget) return { limited: false, used: 0, budget: 0, resetsAt };
    try {
      const today = await readDay(userId, dayOf(now()));
      const used = today.input + today.output;
      return { limited: used >= dailyBudget, used, budget: dailyBudget, resetsAt };
    } catch (error) {
      logger?.warn({ err: error }, 'usage check unavailable, allowing request');
      return { limited: false, used: 0, budget: dailyBudget, resetsAt };
    }
  };

  /** Everything the usage page shows: today, the last `days` days, and a per-agent split. */
  const summary = async (userId, days = 30) => {
    const end = now();
    const dates = Array.from({ length: days }, (_, i) =>
      dayOf(new Date(end.getTime() - (days - 1 - i) * DAY_MS)),
    );
    let rows;
    try {
      rows = await Promise.all(dates.map((date) => readDay(userId, date)));
    } catch (error) {
      logger?.warn({ err: error }, 'usage summary unavailable');
      rows = dates.map((date) => ({ date, input: 0, output: 0, turns: 0, agents: {} }));
    }
    const byAgent = {};
    for (const row of rows) {
      for (const [agent, value] of Object.entries(row.agents)) {
        const total = (byAgent[agent] ??= { agent, tokens: 0, turns: 0 });
        total.tokens += value.tokens;
        total.turns += value.turns;
      }
    }
    const today = rows.at(-1);
    return {
      budget: dailyBudget || null,
      resetsAt: nextMidnight(end).toISOString(),
      today: {
        tokens: today.input + today.output,
        input: today.input,
        output: today.output,
        turns: today.turns,
      },
      days: rows.map(({ date, input, output, turns }) => ({ date, tokens: input + output, turns })),
      byAgent: Object.values(byAgent).sort((a, b) => b.tokens - a.tokens),
    };
  };

  return { record, check, summary, dailyBudget };
};
