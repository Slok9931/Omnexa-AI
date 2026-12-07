import { createSlice } from '@reduxjs/toolkit';

const conversationSlice = createSlice({
  name: 'conversation',
  initialState: {
    conversations: [],
    selectedConversation: null,
  },
  reducers: {
    setConversations: (state, action) => {
      state.conversations = action.payload;
    },
    addConversation: (state, action) => {
      state.conversations.unshift(action.payload);
    },
    setSelectedConversation: (state, action) => {
      state.selectedConversation = action.payload;
    },
    setConversationTitle: (state, action) => {
      const { id, title } = action.payload;
      const conversation = state.conversations.find((conv) => conv._id === id);
      if (conversation) {
        conversation.title = title;
      }
    },
  },
});

export const {setConversations, addConversation, setSelectedConversation, setConversationTitle} = conversationSlice.actions;

export default conversationSlice.reducer;