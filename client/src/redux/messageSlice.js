import { createSlice } from '@reduxjs/toolkit';

const messageSlice = createSlice({
  name: 'message',
  initialState: {
    messages: [],
    artifacts: [],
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
      state.artifacts = action.payload;
    }
  },
});

export const {setMessages, addMessage, setArtifacts} = messageSlice.actions;

export default messageSlice.reducer;