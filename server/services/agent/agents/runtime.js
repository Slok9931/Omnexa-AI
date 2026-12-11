const noop = () => {};

/**
 * Per-request services handed to every graph node through LangGraph's
 * `config.configurable`: `emit(event, data)` pushes live updates to the
 * client, `signal` aborts work when the client disconnects, `documents`
 * gives the PDF agent access to the user's uploaded documents, and `logger`
 * keeps a branch's own failure text in the server log instead of the reply.
 */
export const getRuntime = (config) => ({
  emit: config?.configurable?.emit ?? noop,
  signal: config?.configurable?.signal,
  /** Document service (PDF Q&A); undefined in tests that do not need it. */
  documents: config?.configurable?.documents,
  /** Service logger; undefined in tests that do not need it. */
  logger: config?.configurable?.logger,
});
