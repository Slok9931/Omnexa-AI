import { useCallback, useEffect, useRef, useState } from "react";

const ERROR_MESSAGES = {
  "not-allowed": "Microphone access was blocked. Allow it in your browser's site settings to dictate.",
  "service-not-allowed": "Microphone access was blocked. Allow it in your browser's site settings to dictate.",
  "no-speech": "I did not hear anything. Try again.",
  "audio-capture": "No microphone was found.",
  network: "Speech recognition needs a network connection.",
};

/**
 * Browser dictation (Web Speech API). `onTranscript` receives finalised phrases.
 * `supported` is false in browsers without the API (e.g. Firefox), so the UI can hide the mic.
 */
export function useSpeechRecognition({ onTranscript, onError }) {
  const Recognition = typeof window === "undefined" ? undefined : window.SpeechRecognition || window.webkitSpeechRecognition;
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef(null);
  const handlers = useRef({ onTranscript, onError });
  useEffect(() => {
    handlers.current = { onTranscript, onError };
  });

  const stop = useCallback(() => recognitionRef.current?.stop(), []);

  const start = useCallback(() => {
    if (!Recognition || recognitionRef.current) return;
    const recognition = new Recognition();
    recognition.lang = navigator.language || "en-US";
    recognition.continuous = true;
    recognition.interimResults = false;

    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        if (event.results[i].isFinal) handlers.current.onTranscript(event.results[i][0].transcript.trim());
      }
    };
    recognition.onerror = (event) => {
      if (event.error !== "aborted") handlers.current.onError?.(ERROR_MESSAGES[event.error] ?? "Voice input stopped unexpectedly.");
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setListening(false);
    };

    recognitionRef.current = recognition;
    recognition.start();
    setListening(true);
  }, [Recognition]);

  useEffect(() => () => recognitionRef.current?.abort(), []);

  return { supported: Boolean(Recognition), listening, toggle: listening ? stop : start, stop };
}
