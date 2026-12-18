import { AppError, notFound } from '../../../../shared/errors.js';
import {
  LLM_PROVIDERS,
  MUST_BE_NATIVE,
  NATIVE_FILE_PROVIDERS,
  PROVIDER_LABELS,
  supportsNativeFile,
} from '../../../../shared/llm.js';
import { keyHint } from '../llmVault.js';

const disabled = () =>
  new AppError(503, 'Using your own API keys is not enabled on this server.', {
    code: 'LLM_SETTINGS_DISABLED',
  });

const cannotMakeFiles = (slot, provider) =>
  new AppError(
    422,
    `${PROVIDER_LABELS[provider]} cannot create ${slot === 'image' ? 'images' : 'files'}. ` +
      `For the ${slot} agent choose ${NATIVE_FILE_PROVIDERS[slot].map((p) => PROVIDER_LABELS[p]).join(', ')}.`,
    { code: 'LLM_PROVIDER_CANNOT_CREATE' },
  );

const keyRequired = (provider) =>
  new AppError(422, `Add your ${PROVIDER_LABELS[provider]} API key first.`, {
    code: 'LLM_KEY_REQUIRED',
  });

/**
 * Bring-your-own-key settings. Keys are sealed (AES-256-GCM) before they reach
 * the database and are only ever decrypted for the agent service on the
 * internal route. Nothing the browser can call ever returns a key.
 */
export const createLlmController = ({ User, vault, checkKey, logger }) => {
  const load = async (userId) => {
    const user = await User.findById(userId).select('+llm').lean();
    if (!user) throw notFound('User not found');
    return { keys: { ...user.llm?.keys }, models: { ...user.llm?.models } };
  };

  /** Plaintext keys that can still be decrypted. Unreadable ones (rotated secret) are reported, not thrown. */
  const unseal = (sealedKeys) => {
    const readable = {};
    const unreadable = [];
    for (const provider of LLM_PROVIDERS) {
      if (!sealedKeys[provider]) continue;
      try {
        readable[provider] = vault.open(sealedKeys[provider]);
      } catch {
        unreadable.push(provider);
        logger?.warn({ provider }, 'a stored API key could not be decrypted');
      }
    }
    return { readable, unreadable };
  };

  const pickModels = (models, keys) =>
    Object.fromEntries(
      Object.entries(models)
        .filter(([, choice]) => keys[choice?.provider])
        .map(([slot, { provider, model }]) => [slot, { provider, model }]),
    );

  /** What the browser may see: which providers are connected, a hint, and the model choices. */
  const publicView = (stored) => {
    const { readable, unreadable } = unseal(stored.keys);
    const keys = {};
    for (const [provider, key] of Object.entries(readable)) {
      keys[provider] = { connected: true, hint: keyHint(key) };
    }
    for (const provider of unreadable) keys[provider] = { connected: false, unreadable: true };
    return { enabled: true, keys, models: pickModels(stored.models, readable) };
  };

  return {
    get: async (req, res) => {
      if (!vault) return res.json({ enabled: false, keys: {}, models: {} });
      return res.json(publicView(await load(req.userId)));
    },

    /** `null` removes a key or clears a slot. Removing a key also drops the models that used it. */
    update: async (req, res) => {
      if (!vault) throw disabled();
      const { keys: keyChanges = {}, models: modelChanges = {} } = req.valid.body;
      const stored = await load(req.userId);

      const keys = { ...stored.keys };
      for (const [provider, value] of Object.entries(keyChanges)) {
        if (value === null) delete keys[provider];
        else keys[provider] = vault.seal(value);
      }

      const models = { ...stored.models };
      for (const [slot, choice] of Object.entries(modelChanges)) {
        if (choice === null) delete models[slot];
        else if (!keys[choice.provider]) throw keyRequired(choice.provider);
        else if (MUST_BE_NATIVE.has(slot) && !supportsNativeFile(slot, choice.provider)) {
          throw cannotMakeFiles(slot, choice.provider);
        } else models[slot] = choice;
      }
      for (const [slot, choice] of Object.entries(models)) {
        if (!keys[choice?.provider]) delete models[slot];
      }

      const updated = await User.findByIdAndUpdate(
        req.userId,
        { $set: { llm: { keys, models } } },
        { returnDocument: 'after', runValidators: true },
      )
        .select('+llm')
        .lean();
      if (!updated) throw notFound('User not found');
      return res.json(
        publicView({ keys: { ...updated.llm?.keys }, models: { ...updated.llm?.models } }),
      );
    },

    /** Checks a key (the one typed in, or else the saved one) and lists the models it can use. */
    test: async (req, res) => {
      if (!vault) throw disabled();
      const { provider, apiKey } = req.valid.body;
      let key = apiKey;
      if (!key) {
        const sealed = (await load(req.userId)).keys[provider];
        if (!sealed) throw keyRequired(provider);
        try {
          key = vault.open(sealed);
        } catch {
          throw new AppError(
            422,
            `Your saved ${PROVIDER_LABELS[provider]} key can no longer be read. Please enter it again.`,
            {
              code: 'LLM_KEY_UNREADABLE',
            },
          );
        }
      }
      const { models, imageModels = [] } = await checkKey(provider, key);
      return res.json({ ok: true, provider, models, imageModels });
    },

    /** Service-to-service only: the decrypted settings the agent needs to run a turn. */
    internal: async (req, res) => {
      if (!vault) return res.json({ keys: {}, models: {} });
      const stored = await load(req.userId);
      const { readable } = unseal(stored.keys);
      // Choices whose key can no longer be read are still sent, without a key: the agent then
      // tells the user to re-enter it, instead of quietly running their request on a free model.
      return res.json({ keys: readable, models: pickModels(stored.models, stored.keys) });
    },
  };
};
