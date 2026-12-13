const LIMIT = 4;

/**
 * Runs labelled prompts through the real routing decision and scores the
 * answers. An exact match means the same agents in the same order.
 */
export const runRoutingEval = async ({ cases, decide, now = Date.now }) => {
  const started = now();
  const results = new Array(cases.length);
  let next = 0;
  const worker = async () => {
    while (next < cases.length) {
      const index = next++;
      const { prompt, expected, hasDocuments = false } = cases[index];
      let actual = [];
      let via = 'error';
      try {
        const decision = await decide({ prompt, agent: 'auto', hasDocuments, history: [] });
        actual = decision.plan.map((step) => step.agent);
        via = decision.via;
      } catch {
        // counted as a miss below
      }
      results[index] = {
        prompt: prompt.length > 160 ? `${prompt.slice(0, 160)}…` : prompt,
        expected,
        actual,
        via,
        exact:
          actual.length === expected.length && actual.every((agent, i) => agent === expected[i]),
        firstAgent: actual[0] === expected[0],
      };
    }
  };
  await Promise.all(Array.from({ length: Math.min(LIMIT, cases.length) }, worker));

  const share = (n, of) => (of ? n / of : null);
  const byExpected = new Map();
  for (const result of results) {
    const key = result.expected.join(' + ');
    const row = byExpected.get(key) ?? { agent: key, cases: 0, correct: 0 };
    row.cases += 1;
    row.correct += result.exact ? 1 : 0;
    byExpected.set(key, row);
  }
  return {
    ranAt: now(),
    durationMs: now() - started,
    cases: results.length,
    accuracy: share(results.filter((r) => r.exact).length, results.length),
    firstAgentAccuracy: share(results.filter((r) => r.firstAgent).length, results.length),
    byExpected: [...byExpected.values()].map((row) => ({
      ...row,
      accuracy: share(row.correct, row.cases),
    })),
    viaCounts: results.reduce((acc, r) => ({ ...acc, [r.via]: (acc[r.via] ?? 0) + 1 }), {}),
    failures: results.filter((r) => !r.exact),
  };
};

/** One run at a time, and a short pause between runs, because the planner calls cost tokens. */
export const createRoutingEvalRunner = ({
  cases,
  decide,
  telemetry,
  cooldownMs = 20_000,
  now = Date.now,
}) => {
  let running = null;
  let lastEnd = Number.NEGATIVE_INFINITY;
  return {
    size: cases.length,
    run: async () => {
      if (running) return { status: 'busy' };
      if (now() - lastEnd < cooldownMs)
        return { status: 'cooldown', retryInMs: cooldownMs - (now() - lastEnd) };
      running = runRoutingEval({ cases, decide, now });
      try {
        const run = await running;
        await telemetry.saveEval(run);
        return { status: 'done', run };
      } finally {
        running = null;
        lastEnd = now();
      }
    },
  };
};
