import { createSlice } from "@reduxjs/toolkit";

const initialState = {
  /** PDFs attached to the open conversation. */
  items: [],
  /** The PDF being uploaded/indexed right now: { name } or null. */
  uploading: null,
  /** Server limits, once known (from the document list). */
  limits: null,
};

const documentSlice = createSlice({
  name: "document",
  initialState,
  reducers: {
    setDocuments: (state, action) => {
      state.items = action.payload.documents ?? [];
      state.limits = action.payload.limits ?? state.limits;
    },
    addDocument: (state, action) => {
      state.items.push(action.payload);
    },
    removeDocument: (state, action) => {
      state.items = state.items.filter((document) => document.id !== action.payload);
    },
    setUploading: (state, action) => {
      state.uploading = action.payload;
    },
    resetDocuments: (state) => {
      state.items = [];
      state.uploading = null;
    },
  },
});

export const { setDocuments, addDocument, removeDocument, setUploading, resetDocuments } = documentSlice.actions;
export default documentSlice.reducer;
