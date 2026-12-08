import { uploadBuffer } from "../config/cloudinary.js";
import { createOutline, fileResult } from "../utils/outline.js";
import { buildPdf } from "../utils/buildPdf.js";

export const pdfAgent = async (state) => {
  const outline = await createOutline(state, "You write a clear, well structured document.");
  const buffer = await buildPdf(outline);
  const url = await uploadBuffer(buffer, { resourceType: "raw", extension: "pdf" });
  return fileResult(state, { title: outline.title, format: "pdf", url });
};
