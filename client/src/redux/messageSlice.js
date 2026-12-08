import { createSlice } from '@reduxjs/toolkit';

const messageSlice = createSlice({
  name: 'message',
  initialState: {
    messages: [],
    artifacts: [],
    activeArtifactId: null,
    artifactOpenRequest: 0,
    localRevision: 0,
  },
  reducers: {
    setMessages: (state, action) => {
      state.messages = action.payload;
    },
    addMessage: (state, action) => {
      state.messages.push(action.payload);
      state.localRevision += 1;
    },
    setArtifacts: (state, action) => {
      state.artifacts = (action.payload || []).filter((artifact) =>
        artifact.files?.length || (['pdf', 'pptx'].includes(artifact.format) && artifact.url)
      );
      if (!state.artifacts.some((artifact) => artifact.id === state.activeArtifactId)) {
        state.activeArtifactId = state.artifacts.at(-1)?.id ?? null;
      }
    },
    openArtifact: (state, action) => {
      if (typeof action.payload === 'object') {
        state.activeArtifactId = action.payload.artifactId;
        state.activeArtifactFileName = action.payload.fileName;
      } else {
        state.activeArtifactId = action.payload;
        state.activeArtifactFileName = null;
      }
      state.artifactOpenRequest += 1;
    }
  },
});

export const {setMessages, addMessage, setArtifacts, openArtifact} = messageSlice.actions;

export default messageSlice.reducer;