import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cert, getApps, initializeApp } from 'firebase-admin/app';

const DEFAULT_KEY_PATH = './serviceAccountKey.json';

export const loadServiceAccount = (source = process.env) => {
  if (source.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      return JSON.parse(source.FIREBASE_SERVICE_ACCOUNT_JSON);
    } catch (error) {
      throw new Error(`Could not parse FIREBASE_SERVICE_ACCOUNT_JSON: ${error.message}`);
    }
  }

  const keyPath = resolve(process.cwd(), source.FIREBASE_SERVICE_ACCOUNT_PATH || DEFAULT_KEY_PATH);
  try {
    return JSON.parse(readFileSync(keyPath, 'utf8'));
  } catch (error) {
    throw new Error(
      `Could not load the Firebase service account from "${keyPath}": ${error.message}. ` +
        'Set FIREBASE_SERVICE_ACCOUNT_PATH or place serviceAccountKey.json in the auth service folder.',
    );
  }
};

// Initialised lazily so the service can boot (and be tested) without credentials.
export const getFirebaseApp = () =>
  getApps()[0] ?? initializeApp({ credential: cert(loadServiceAccount()) });
