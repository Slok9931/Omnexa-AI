import { createSlice } from "@reduxjs/toolkit";

export const DEFAULT_PREFERENCES = { customInstructions: "", defaultAgent: "auto", webContext: true };

const userSlice = createSlice({
  name: "user",
  initialState: {
    user: null,
    /** False until the first /me call settles, so we do not flash the sign-in dialog. */
    checked: false,
    preferences: DEFAULT_PREFERENCES,
  },
  reducers: {
    setUser: (state, action) => {
      state.user = action.payload;
      state.checked = true;
      if (action.payload?.preferences) {
        state.preferences = { ...DEFAULT_PREFERENCES, ...action.payload.preferences };
      }
    },
    clearUser: (state) => {
      state.user = null;
      state.checked = true;
      state.preferences = DEFAULT_PREFERENCES;
    },
    setPreferences: (state, action) => {
      state.preferences = { ...DEFAULT_PREFERENCES, ...action.payload };
    },
  },
});

export const { setUser, clearUser, setPreferences } = userSlice.actions;
export default userSlice.reducer;
