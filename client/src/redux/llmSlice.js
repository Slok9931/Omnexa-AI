import { createSlice } from "@reduxjs/toolkit";
import { clearUser } from "./userSlice";

const initialState = { loaded: false, enabled: true, keys: {}, models: {} };

/** The user's own-model settings as the server describes them: hints only, never keys. */
const llmSlice = createSlice({
  name: "llm",
  initialState,
  reducers: {
    setLlmSettings: (state, action) => {
      state.loaded = true;
      state.enabled = action.payload?.enabled !== false;
      state.keys = action.payload?.keys ?? {};
      state.models = action.payload?.models ?? {};
    },
  },
  // Signing out must not leave one person's model choices on screen for the next.
  extraReducers: (builder) => {
    builder.addCase(clearUser, () => initialState);
  },
});

export const { setLlmSettings } = llmSlice.actions;
export default llmSlice.reducer;
