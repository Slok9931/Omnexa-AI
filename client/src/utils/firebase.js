import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";

const env = import.meta.env;

// Firebase web config is a public identifier (not a secret). Values come from
// the environment so forks can point at their own project; the original
// project's values remain the fallback so existing setups keep working.
const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || "omnexa-ai-ab893.firebaseapp.com",
  projectId: env.VITE_FIREBASE_PROJECT_ID || "omnexa-ai-ab893",
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || "omnexa-ai-ab893.firebasestorage.app",
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || "324777755874",
  appId: env.VITE_FIREBASE_APP_ID || "1:324777755874:web:c6478ca333232579e30abb",
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID || "G-G0LSL78NH4",
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
