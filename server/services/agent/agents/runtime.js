const noop = () => {};

/**
 * Per-request services handed to every graph node through LangGraph's
 * `config.configurable`: `emit(event, data)` pushes live updates to the
 * client, `signal` aborts work when the client disconnects, and `documents`
 * gives the PDF agent access to the user's uploaded documents.
 */
export const getRuntime = (config) => ({
  emit: config?.configurable?.emit ?? noop,
  signal: config?.configurable?.signal,
  /** Document service (PDF Q&A); undefined in tests that do not need it. */
  documents: config?.configurable?.documents,
});
