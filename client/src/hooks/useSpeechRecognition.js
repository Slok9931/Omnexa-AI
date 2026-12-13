import { useCallback, useEffect, useRef, useState } from "react";
import api from "../utils/axios";
import { toApiError } from "../utils/apiError";

/**
 * Browser dictation: the mic records a clip with MediaRecorder and posts it to
 * the agent service, which transcribes it. Nothing here depends on the Web
 * Speech API, which is unavailable or blocked in too many browsers.
 *
 * `listening` only turns true once the recorder is genuinely running, so the
 * button can never claim to be listening while nothing is being captured.
 */
const MAX_RECORDING_MS = 120_000;
/** Anything shorter than this is a mis-tap, not dictation. */
const MIN_RECORDING_MS = 400;

/** Most preferred first; the first one the browser supports wins. */
const RECORDER_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

const recorderType = () => {
  if (typeof window.MediaRecorder?.isTypeSupported !== "function") return "";
  return RECORDER_TYPES.find((type) => window.MediaRecorder.isTypeSupported(type)) ?? "";
};

const extensionFor = (mimeType) =>
  mimeType.includes("mp4") ? "m4a" : mimeType.includes("ogg") ? "ogg" : "webm";

/** Why the microphone could not be opened, in words the user can act on. */
const microphoneError = (error) => {
  switch (error?.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Microphone access is blocked for this site. Open the microphone icon in your browser's address bar, choose Allow, then press the mic again.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "No microphone was found. Plug one in, or check the system sound input, and try again.";
    case "NotReadableError":
      return "The microphone is already in use by another app. Close that app and try again.";
    default:
      return `The microphone could not be opened (${error?.name || "unknown error"}): ${error?.message || "no details"}.`;
  }
};

export function useSpeechRecognition({ onTranscript, onError }) {
  const supported =
    typeof window !== "undefined" &&
    typeof window.MediaRecorder !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function";

  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const sessionRef = useRef(null);
  const uploadingRef = useRef(false);
  const handlers = useRef({ onTranscript, onError });
  useEffect(() => {
    handlers.current = { onTranscript, onError };
  });

  const fail = useCallback((message, error) => {
    // The real reason goes to the console as well; the toast keeps the code so a
    // report of "the mic does not work" can be traced to a cause.
    if (error) console.error("Voice input:", error);
    handlers.current.onError?.(message);
  }, []);

  const transcribe = useCallback(
    async (session) => {
      session.stream.getTracks().forEach((track) => track.stop());
      if (session.discard) return;

      const duration = session.stoppedAt - session.startedAt;
      const blob = new Blob(session.chunks, { type: session.mimeType || "audio/webm" });
      if (duration < MIN_RECORDING_MS || !blob.size) {
        fail("That was too short to transcribe. Press the mic, speak, then press it again.");
        return;
      }

      setTranscribing(true);
      uploadingRef.current = true;
      try {
        const body = new FormData();
        body.append("audio", blob, `dictation.${extensionFor(blob.type)}`);
        const { data } = await api.post("/agent/transcribe", body);
        const text = String(data?.text ?? "").trim();
        if (text) handlers.current.onTranscript?.(text);
        else fail("I could not make out any speech in that recording. Try again, closer to the mic.");
      } catch (error) {
        const apiError = toApiError(error);
        fail(`${apiError.message} (${apiError.code || "TRANSCRIBE_FAILED"})`, error);
      } finally {
        uploadingRef.current = false;
        setTranscribing(false);
      }
    },
    [fail],
  );

  const stop = useCallback(() => {
    const session = sessionRef.current;
    if (!session) return;
    sessionRef.current = null;
    clearTimeout(session.timer);
    session.stoppedAt = Date.now();
    setListening(false);
    if (session.recorder.state !== "inactive") session.recorder.stop();
    else session.stream.getTracks().forEach((track) => track.stop());
  }, []);

  /** Drops the clip without transcribing it, for a draft that is being sent. */
  const cancel = useCallback(() => {
    const session = sessionRef.current;
    if (!session) return;
    sessionRef.current = null;
    clearTimeout(session.timer);
    session.discard = true;
    setListening(false);
    if (session.recorder.state !== "inactive") session.recorder.stop();
    else session.stream.getTracks().forEach((track) => track.stop());
  }, []);

  const start = useCallback(async () => {
    if (sessionRef.current || uploadingRef.current) return;
    if (!supported) {
      fail("This browser cannot record audio. Chrome, Edge or Safari can.");
      return;
    }

    // Ask for the microphone first: a refusal is the user's to fix, and it is
    // reported in its own words rather than as a generic failure.
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      fail(microphoneError(error), error);
      return;
    }

    const mimeType = recorderType();
    let recorder;
    try {
      recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop());
      fail(`Recording could not start (${error?.name || "MediaRecorder error"}).`, error);
      return;
    }

    const session = {
      stream,
      recorder,
      chunks: [],
      mimeType: recorder.mimeType || mimeType,
      startedAt: 0,
      stoppedAt: 0,
      timer: null,
      discard: false,
    };
    recorder.ondataavailable = (event) => {
      if (event.data?.size) session.chunks.push(event.data);
    };
    recorder.onerror = (event) => {
      session.discard = true;
      fail(`Recording stopped with an error (${event?.error?.name || "unknown"}).`, event?.error);
    };
    recorder.onstop = () => {
      session.stoppedAt = session.stoppedAt || Date.now();
      void transcribe(session);
    };

    try {
      recorder.start(1000);
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop());
      fail(`Recording could not start (${error?.name || "MediaRecorder error"}).`, error);
      return;
    }

    session.startedAt = Date.now();
    sessionRef.current = session;
    setListening(true);
    // A forgotten mic stops on its own instead of posting an endless clip.
    session.timer = setTimeout(stop, MAX_RECORDING_MS);
  }, [fail, stop, supported, transcribe]);

  useEffect(
    () => () => {
      const session = sessionRef.current;
      if (!session) return;
      session.discard = true;
      clearTimeout(session.timer);
      if (session.recorder.state !== "inactive") session.recorder.stop();
      session.stream.getTracks().forEach((track) => track.stop());
      sessionRef.current = null;
    },
    [],
  );

  return { supported, listening, transcribing, toggle: listening ? stop : start, stop, cancel };
}
