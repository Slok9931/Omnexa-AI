const noop = () => {};

/**
 * Per-request services handed to every graph node through LangGraph's
 * `config.configurable`: `emit(event, data)` pushes live updates to the
 * client and `signal` aborts work when the client disconnects.
 */
export const getRuntime = (config) => ({
  emit: config?.configurable?.emit ?? noop,
  signal: config?.configurable?.signal,
});
