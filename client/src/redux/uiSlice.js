import { createSlice, nanoid } from "@reduxjs/toolkit";

const MAX_TOASTS = 4;

const uiSlice = createSlice({
  name: "ui",
  initialState: {
    toasts: [],
    settingsOpen: false,
    usageOpen: false,
    developerOpen: false,
    paletteOpen: false,
    /** Mobile sidebar drawer; desktop collapse state is local to the Sidebar. */
    sidebarOpen: false,
  },
  reducers: {
    pushToast: {
      reducer: (state, action) => {
        state.toasts.push(action.payload);
        if (state.toasts.length > MAX_TOASTS) state.toasts.shift();
      },
      prepare: ({ type = "info", message, duration = 5000 }) => ({
        payload: { id: nanoid(), type, message, duration },
      }),
    },
    dismissToast: (state, action) => {
      state.toasts = state.toasts.filter((toast) => toast.id !== action.payload);
    },
    setSettingsOpen: (state, action) => {
      state.settingsOpen = action.payload;
    },
    setUsageOpen: (state, action) => {
      state.usageOpen = action.payload;
    },
    setDeveloperOpen: (state, action) => {
      state.developerOpen = action.payload;
    },
    setPaletteOpen: (state, action) => {
      state.paletteOpen = action.payload;
    },
    setSidebarOpen: (state, action) => {
      state.sidebarOpen = action.payload;
    },
  },
});

export const { pushToast, dismissToast, setSettingsOpen, setUsageOpen, setDeveloperOpen, setPaletteOpen, setSidebarOpen } = uiSlice.actions;
export default uiSlice.reducer;
