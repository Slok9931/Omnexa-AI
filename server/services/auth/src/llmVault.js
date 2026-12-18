import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

const VERSION = 'v1';
const ALGORITHM = 'aes-256-gcm';

/**
 * Seals users' third-party API keys before they touch the database.
 * AES-256-GCM: the auth tag makes any tampering (or a wrong secret) fail loudly
 * instead of yielding garbage. The cipher key is derived from the secret with
 * HKDF, so any long random string works as KEY_ENCRYPTION_SECRET.
 *
 * Returns null when no secret is configured: the feature is then off.
 */
export const createKeyVault = (secret) => {
  if (!secret) return null;
  const key = Buffer.from(
    hkdfSync('sha256', secret, 'omnexa.llm-vault.salt', 'omnexa.llm-vault.v1', 32),
  );

  const seal = (plaintext) => {
    const iv = randomBytes(12);
    const cipher = createCipheriv(ALGORITHM, key, iv);
    const body = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
    return [VERSION, iv, cipher.getAuthTag(), body]
      .map((part) => (Buffer.isBuffer(part) ? part.toString('base64url') : part))
      .join('.');
  };

  /** Returns the plaintext, or throws when the value is malformed, tampered with, or sealed with another secret. */
  const open = (sealed) => {
    const [version, iv, tag, body] = String(sealed ?? '').split('.');
    if (version !== VERSION || !iv || !tag || !body) throw new Error('Unrecognised sealed value');
    const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(body, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  };

  return { seal, open };
};

/** `sk-proj-abcdef1234` -> `…1234`. Enough to recognise a key, useless to anyone else. */
export const keyHint = (key) => `…${String(key).slice(-4)}`;
