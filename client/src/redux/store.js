import { configureStore } from "@reduxjs/toolkit";
import userReducer from "./userSlice";
import conversationReducer from "./conversationSlice";
import messageReducer from "./messageSlice";
import uiReducer from "./uiSlice";
import documentReducer from "./documentSlice";
import llmReducer from "./llmSlice";

export const createStore = () =>
  configureStore({
    reducer: {
      user: userReducer,
      conversation: conversationReducer,
      message: messageReducer,
      ui: uiReducer,
      document: documentReducer,
      llm: llmReducer,
    },
  });

export const store = createStore();
