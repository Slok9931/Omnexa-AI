import { AppError } from '../../../shared/errors.js';

/**
 * The one sentence a user sees when a branch cannot finish its part of the
 * request. A branch's own text is never shown: an error sentence written by a
 * model reads like internal plumbing, and a stack or config hint names things
 * the user cannot act on. The real reason goes to the server log instead.
 */
export const FAILURE_REPLY =
  "Sorry, I couldn't finish that request. Please try again, or tell me a little more about what you need.";

const noop = () => {};

/** Writes the real reason to the server log, tagged with the branch that failed. */
export const logBranchFailure = (error, { logger, agent, step } = {}) => {
  const log = logger?.warn ?? noop;
  log.call(logger, { err: error, agent, step }, 'agent branch failed');
};

/**
 * A user-safe error for the response path. The branch's own text is logged and
 * only the curated `message` reaches the user.
 */
export const userFailure = (
  error,
  { logger, agent, step, status = 502, code = 'AGENT_FAILED', message = FAILURE_REPLY } = {},
) => {
  logBranchFailure(error, { logger, agent, step });
  return new AppError(status, message, { code, cause: error });
};
