// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: "omnexa-ai-ab893.firebaseapp.com",
  projectId: "omnexa-ai-ab893",
  storageBucket: "omnexa-ai-ab893.firebasestorage.app",
  messagingSenderId: "324777755874",
  appId: "1:324777755874:web:c6478ca333232579e30abb",
  measurementId: "G-G0LSL78NH4"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

export const googleProvider = new GoogleAuthProvider();