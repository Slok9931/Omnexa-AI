import { createSlice } from "@reduxjs/toolkit";

const idleStream = { active: false, text: "", agent: null, status: null, sources: [], error: null, errorCode: null };

const isOpenable = (artifact) =>
  artifact.files?.length || (["pdf", "pptx"].includes(artifact.format) && artifact.url);

const messageSlice = createSlice({
  name: "message",
  initialState: {
    messages: [],
    artifacts: [],
    activeArtifactId: null,
    activeArtifactFileName: null,
    artifactOpenRequest: 0,
    localRevision: 0,
    /** Which conversation `messages` currently belongs to (null = none loaded). */
    loadedFor: null,
    /** Live state of the assistant reply that is currently being generated. */
    stream: idleStream,
  },
  reducers: {
    setMessages: (state, action) => {
      state.messages = action.payload;
    },
    setLoadedFor: (state, action) => {
      state.loadedFor = action.payload;
    },
    addMessage: (state, action) => {
      state.messages.push(action.payload);
      state.localRevision += 1;
    },
    /** Shallow-merge `changes` into the message with this `_id`. */
    updateMessage: (state, action) => {
      const { id, changes } = action.payload;
      const message = state.messages.find((item) => item._id === id);
      if (message) Object.assign(message, changes);
    },
    removeMessage: (state, action) => {
      state.messages = state.messages.filter((message) => message._id !== action.payload);
      state.localRevision += 1;
    },
    /** Regenerate: drop every assistant message after the last user message. */
    removeTrailingAssistantMessages: (state) => {
      while (state.messages.at(-1)?.role === "assistant") state.messages.pop();
      state.localRevision += 1;
    },
    setArtifacts: (state, action) => {
      state.artifacts = (action.payload || []).filter(isOpenable);
      if (!state.artifacts.some((artifact) => artifact.id === state.activeArtifactId)) {
        state.activeArtifactId = state.artifacts.at(-1)?.id ?? null;
      }
    },
    openArtifact: (state, action) => {
      if (typeof action.payload === "object") {
        state.activeArtifactId = action.payload.artifactId;
        state.activeArtifactFileName = action.payload.fileName;
      } else {
        state.activeArtifactId = action.payload;
        state.activeArtifactFileName = null;
      }
      state.artifactOpenRequest += 1;
    },

    startStream: (state, action) => {
      state.stream = { ...idleStream, active: true, agent: action.payload?.agent ?? null };
    },
    setStreamAgent: (state, action) => {
      state.stream.agent = action.payload;
    },
    setStreamStatus: (state, action) => {
      state.stream.status = action.payload;
    },
    setStreamSources: (state, action) => {
      state.stream.sources = action.payload;
    },
    appendStreamText: (state, action) => {
      state.stream.text += action.payload;
      state.stream.status = null;
    },
    /** Ends streaming. The finished message is added separately by the caller. */
    endStream: (state) => {
      state.stream = idleStream;
    },
    /** Keeps what was generated so far visible next to the error. */
    failStream: (state, action) => {
      const result = typeof action.payload === "string" ? { message: action.payload } : action.payload;
      state.stream = {
        ...state.stream,
        active: false,
        status: null,
        error: result.message,
        errorCode: result.code ?? null,
      };
    },
    clearStreamError: (state) => {
      state.stream.error = null;
      state.stream.errorCode = null;
    },
  },
});

export const {
  setMessages,
  setLoadedFor,
  addMessage,
  updateMessage,
  removeMessage,
  removeTrailingAssistantMessages,
  setArtifacts,
  openArtifact,
  startStream,
  setStreamAgent,
  setStreamStatus,
  setStreamSources,
  appendStreamText,
  endStream,
  failStream,
  clearStreamError,
} = messageSlice.actions;

export default messageSlice.reducer;
