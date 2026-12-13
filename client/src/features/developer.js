import api from "../utils/axios";

/** True when the signed-in email is on the gateway's DEVELOPER_EMAILS list. */
export const getDevAccess = async () =>
  (await api.get("/agent/dev/access")).data.allowed === true;

/** The six headline metrics plus the breakdowns behind them. `days` is 1, 7 or 30. */
export const getDevSummary = async (days) =>
  (await api.get("/agent/dev/summary", { params: { days } })).data;

/** The most recent turns, without any message text. */
export const getDevTurns = async (limit = 25) =>
  (await api.get("/agent/dev/turns", { params: { limit } })).data.turns;

/** The last routing check, if one has been run. */
export const getRoutingEval = async () =>
  (await api.get("/agent/dev/eval/routing")).data;

/** Runs the labelled prompts through the router. Costs a few planner calls. */
export const runRoutingEval = async () =>
  (await api.post("/agent/dev/eval/routing")).data;
