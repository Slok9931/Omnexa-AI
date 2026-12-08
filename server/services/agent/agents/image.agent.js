import axios from "axios";
import { uploadBuffer } from "../config/cloudinary.js";

export const imageAgent = async (state) => {
  const model = process.env.IMAGE_MODEL || "gemini-2.5-flash-image";
  const { data } = await axios.post(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    { contents: [{ parts: [{ text: state.prompt }] }] },
    { headers: { "x-goog-api-key": process.env.GOOGLE_API_KEY }, timeout: 120000 },
  );
  const image = data.candidates?.[0]?.content?.parts?.find((part) => part.inlineData)?.inlineData;
  if (!image) throw new Error("No image was returned. Try describing it differently.");

  const url = await uploadBuffer(Buffer.from(image.data, "base64"), { resourceType: "image" });
  return { ...state, aiResponse: "Here is your image.", images: [url], artifacts: [] };
};
