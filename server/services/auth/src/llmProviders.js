import { AppError } from '../../../shared/errors.js';
import { PROVIDER_LABELS } from '../../../shared/llm.js';

const TIMEOUT_MS = 8_000;

/**
 * Fixed endpoints: a user can never point the server at a URL of their choosing.
 * Each check proves the key works and lists the chat models the account can use.
 */
const unique = (ids) => [...new Set(ids.filter(Boolean))].sort();

const CHECKS = {
  openai: {
    url: 'https://api.openai.com/v1/models?limit=1000',
    headers: (key) => ({ Authorization: `Bearer ${key}` }),
    nextUrl: (body, url) => {
      if (!body.has_more || !body.last_id) return null;
      const next = new URL(url);
      next.searchParams.set('after', body.last_id);
      return next.toString();
    },
    models: (body) =>
      unique(
        (body.data ?? [])
          .map((m) => m.id)
          .filter(
            (id) =>
              /^(gpt|o\d|chatgpt)/.test(id) &&
              !/embed|audio|tts|whisper|image|transcribe|realtime|moderation/.test(id),
          ),
      ),
    imageModels: (body) =>
      unique(
        (body.data ?? []).map((m) => m.id).filter((id) => /^(gpt-image|chatgpt-image)/.test(id)),
      ),
  },
  anthropic: {
    url: 'https://api.anthropic.com/v1/models?limit=100',
    headers: (key) => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
    nextUrl: (body, url) => {
      if (!body.has_more || !body.last_id) return null;
      const next = new URL(url);
      next.searchParams.set('after_id', body.last_id);
      return next.toString();
    },
    models: (body) => unique((body.data ?? []).map((m) => m.id)),
  },
  google: {
    url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=200',
    headers: (key) => ({ 'x-goog-api-key': key }),
    // Gemini answers an invalid key with a 400 rather than a 401.
    invalidStatuses: [400, 401, 403],
    nextUrl: (body, url) => {
      if (!body.nextPageToken) return null;
      const next = new URL(url);
      next.searchParams.set('pageToken', body.nextPageToken);
      return next.toString();
    },
    models: (body) =>
      unique(
        (body.models ?? [])
          .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
          .map((m) => String(m.name).replace(/^models\//, ''))
          .filter((id) => id.startsWith('gemini') && !/image/.test(id)),
      ),
    imageModels: (body) =>
      unique(
        (body.models ?? [])
          .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
          .map((m) => String(m.name).replace(/^models\//, ''))
          .filter((id) => /image/.test(id)),
      ),
  },
  openrouter: {
    // /models is public and says nothing about the key, so verify against /auth/key.
    url: 'https://openrouter.ai/api/v1/auth/key',
    headers: (key) => ({ Authorization: `Bearer ${key}` }),
    modelsUrl: 'https://openrouter.ai/api/v1/models',
    models: (body) =>
      unique(
        (body.data ?? [])
          .filter(
            (m) =>
              !m.architecture?.output_modalities?.includes('image') ||
              m.architecture?.output_modalities?.includes('text'),
          )
          .map((m) => m.id),
      ),
    imageModels: (body) =>
      unique(
        (body.data ?? [])
          .filter((m) => m.architecture?.output_modalities?.includes('image'))
          .map((m) => m.id),
      ),
  },
};

const invalidKey = (provider) =>
  new AppError(422, `${PROVIDER_LABELS[provider]} rejected that API key.`, {
    code: 'PROVIDER_KEY_INVALID',
  });

/**
 * Verifies an API key against its provider. `fetchImpl` is injectable for tests.
 * Resolves to `{ models, imageModels }`; throws 422 for a rejected key and 502 when the
 * provider cannot be reached.
 */
export const checkProviderKey = async (provider, apiKey, { fetchImpl = fetch } = {}) => {
  const check = CHECKS[provider];
  if (!check) throw new AppError(400, 'Unknown provider', { code: 'UNKNOWN_PROVIDER' });

  const call = async (url, headers) => {
    try {
      return await fetchImpl(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      throw new AppError(502, `Could not reach ${PROVIDER_LABELS[provider]} to check the key.`, {
        code: 'PROVIDER_UNAVAILABLE',
        cause: error,
      });
    }
  };

  const response = await call(check.url, check.headers(apiKey));
  if ((check.invalidStatuses ?? [401, 403]).includes(response.status)) throw invalidKey(provider);
  if (!response.ok) {
    throw new AppError(
      502,
      `${PROVIDER_LABELS[provider]} could not check the key right now (HTTP ${response.status}).`,
      { code: 'PROVIDER_UNAVAILABLE' },
    );
  }

  let body = await response.json().catch(() => ({}));
  let firstUrl = check.url;
  if (check.modelsUrl) {
    // Listing is a nicety: a failure here must not mark a valid key invalid.
    const listing = await call(check.modelsUrl, check.headers(apiKey)).catch(() => null);
    if (!listing?.ok) return { models: [], imageModels: [] };
    body = await listing.json().catch(() => ({}));
    firstUrl = check.modelsUrl;
  }

  // Providers may expose a long catalogue. Walk every page, but keep listing
  // failures soft: a valid key remains valid even if discovery is interrupted.
  const models = [...check.models(body)];
  const imageModels = [...(check.imageModels?.(body) ?? [])];
  let pageUrl = check.nextUrl?.(body, firstUrl);
  while (pageUrl) {
    const page = await call(pageUrl, check.headers(apiKey)).catch(() => null);
    if (!page?.ok) break;
    body = await page.json().catch(() => ({}));
    models.push(...check.models(body));
    imageModels.push(...(check.imageModels?.(body) ?? []));
    pageUrl = check.nextUrl?.(body, pageUrl);
  }
  return { models: unique(models), imageModels: unique(imageModels) };
};
