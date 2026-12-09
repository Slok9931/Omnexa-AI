import { configureStore } from "@reduxjs/toolkit";
import userReducer from "./userSlice";
import conversationReducer from "./conversationSlice";
import messageReducer from "./messageSlice";
import uiReducer from "./uiSlice";
import documentReducer from "./documentSlice";

export const createStore = () =>
  configureStore({
    reducer: {
      user: userReducer,
      conversation: conversationReducer,
      message: messageReducer,
      ui: uiReducer,
      document: documentReducer,
    },
  });

export const store = createStore();
