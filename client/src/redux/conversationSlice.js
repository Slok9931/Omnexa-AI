import { createSlice } from "@reduxjs/toolkit";
import { sortConversations } from "../utils/groupConversations";

export const CONTEXT_LOCKS_STORAGE_KEY = "omnexa.context-locked-conversations";

const readContextLockedIds = () => {
  try {
    const ids = JSON.parse(globalThis.localStorage?.getItem(CONTEXT_LOCKS_STORAGE_KEY) ?? "[]");
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
};

const conversationSlice = createSlice({
  name: "conversation",
  initialState: {
    conversations: [],
    selectedConversation: null,
    contextLockedIds: readContextLockedIds(),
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
    lockConversationContext: (state, action) => {
      if (!state.contextLockedIds.includes(action.payload)) state.contextLockedIds.push(action.payload);
    },
    clearContextLocks: (state) => {
      state.contextLockedIds = [];
    },
    /** Merge changes (title, pinned, ...) into a conversation everywhere it appears. */
    patchConversation: (state, action) => {
      const { id, ...changes } = action.payload;
      const target = state.conversations.find((conversation) => conversation._id === id);
      if (target) Object.assign(target, changes);
      if (state.selectedConversation?._id === id) Object.assign(state.selectedConversation, changes);
      state.conversations = sortConversations(state.conversations);
    },
    setConversationTitle: (state, action) => {
      const { id, title } = action.payload;
      const conversation = state.conversations.find((conv) => conv._id === id);
      if (conversation) conversation.title = title;
      if (state.selectedConversation?._id === id) state.selectedConversation.title = title;
    },
    /** A new message moves its conversation to the top of its group. */
    touchConversation: (state, action) => {
      const conversation = state.conversations.find((conv) => conv._id === action.payload);
      if (conversation) conversation.updatedAt = new Date().toISOString();
      state.conversations = sortConversations(state.conversations);
    },
    removeConversation: (state, action) => {
      state.conversations = state.conversations.filter((conversation) => conversation._id !== action.payload);
      if (state.selectedConversation?._id === action.payload) state.selectedConversation = null;
    },
  },
});

export const {
  setConversations,
  addConversation,
  setSelectedConversation,
  lockConversationContext,
  clearContextLocks,
  patchConversation,
  setConversationTitle,
  touchConversation,
  removeConversation,
} = conversationSlice.actions;

export default conversationSlice.reducer;
