import { configureStore } from "@reduxjs/toolkit";
import userReducer from "./userSlice";
import conversationReducer from "./conversationSlice";
import messageReducer from "./messageSlice";
import uiReducer from "./uiSlice";

export const createStore = () =>
  configureStore({
    reducer: {
      user: userReducer,
      conversation: conversationReducer,
      message: messageReducer,
      ui: uiReducer,
    },
  });

export const store = createStore();
