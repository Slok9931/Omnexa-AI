import { uploadBuffer } from "../config/cloudinary.js";
import { createOutline, fileResult } from "../utils/outline.js";
import { buildPpt } from "../utils/buildPpt.js";

export const pptAgent = async (state) => {
  const outline = await createOutline(state, "You write a presentation of 5 to 10 slides: one section per slide, 3 to 5 short bullets each. Follow any slide count the user gives.");
  const buffer = await buildPpt(outline);
  const url = await uploadBuffer(buffer, { resourceType: "raw", extension: "pptx" });
  return fileResult(state, { title: outline.title, format: "pptx", url });
};
