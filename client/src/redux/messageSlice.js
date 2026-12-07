import { createSlice } from '@reduxjs/toolkit';

const messageSlice = createSlice({
  name: 'message',
  initialState: {
    messages: [],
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
  },
});

export const {setMessages, addMessage} = messageSlice.actions;

export default messageSlice.reducer;