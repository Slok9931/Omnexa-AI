import { AppError } from '../../../shared/errors.js';
import { PROVIDER_LABELS } from '../../../shared/llm.js';

const statusOf = (error) => {
  const status = error?.status ?? error?.statusCode ?? error?.response?.status;
  return Number.isInteger(status) ? status : undefined;
};

/**
 * Turns a failure from a user's own provider account into something they can
 * act on. Only our own wording is returned: the provider's message can echo
 * part of a key, so it stays in the server log.
 *
 * Returns null for anything else (outages, bugs, our own AppErrors), which
 * keeps the usual generic handling. Never applies to the free models.
 *
 * 401 is deliberately not used for a bad key: the web app treats a 401 as an
 * expired session and signs the user out.
 */
export const classifyProviderError = (error, llm) => {
  if (!llm || !error || error instanceof AppError) return null;
  const label = PROVIDER_LABELS[llm.provider] ?? llm.provider;
  const status = statusOf(error);
  const text = String(error.message ?? '');

  if (status >= 500) return null;

  if (
    status === 401 ||
    status === 403 ||
    /incorrect api key|invalid api key|invalid x-api-key|api key not valid|api_key_invalid|authentication[_ ]error|invalid_api_key|no auth credentials|unauthorized/i.test(
      text,
    )
  ) {
    return new AppError(
      422,
      `${label} rejected your API key. Check it in Settings > Models, or switch back to the default model.`,
      { code: 'PROVIDER_KEY_INVALID', cause: error },
    );
  }
  if (
    status === 402 ||
    /insufficient[_ ](quota|credit|funds)|billing|credit balance|exceeded your current quota/i.test(
      text,
    )
  ) {
    return new AppError(
      422,
      `Your ${label} account has no credit or quota left. Add credit with ${label}, or pick another model in Settings > Models.`,
      { code: 'PROVIDER_BILLING', cause: error },
    );
  }
  if (status === 429 || /rate[_ ]limit|too many requests|resource[_ ]exhausted/i.test(text)) {
    return new AppError(
      429,
      `${label} is rate limiting your API key. Please wait a moment and try again.`,
      { code: 'PROVIDER_RATE_LIMITED', cause: error },
    );
  }
  if (
    status === 404 ||
    /model.{0,60}(not found|does not exist|not available)|not_found_error|no such model|unknown model/i.test(
      text,
    )
  ) {
    return new AppError(
      422,
      `${label} does not offer a model called "${llm.model}" for your key. Pick another in Settings > Models.`,
      { code: 'PROVIDER_MODEL_NOT_FOUND', cause: error },
    );
  }
  if (status === 400 || status === 422) {
    return new AppError(
      422,
      `${label} refused the request for "${llm.model}". Check that this model suits what this agent does (for example creating images or files), or pick another in Settings > Models.`,
      { code: 'PROVIDER_REQUEST_REJECTED', cause: error },
    );
  }
  return null;
};
