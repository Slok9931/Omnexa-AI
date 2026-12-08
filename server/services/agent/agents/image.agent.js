import axios from "axios";
import { uploadBuffer } from "../config/cloudinary.js";

const SYSTEM_PROMPT = `# Role

You are Omnexa AI's image agent. Create one image that matches the user's request.

# Rules

- Keep every subject, style, color, text and layout detail the user gives.
- Where details are missing, choose a fitting composition, lighting and style.
- Add no text, logos or watermarks unless asked.
- Do not create sexual, hateful or graphically violent images, or deceptive images of real people.`;

export const imageAgent = async (state) => {
  const model = process.env.IMAGE_MODEL || "gemini-2.5-flash-image";
  const { data } = await axios.post(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    { contents: [{ parts: [{ text: `${SYSTEM_PROMPT}\n\n# User request\n\n${state.prompt}` }] }] },
    { headers: { "x-goog-api-key": process.env.GOOGLE_API_KEY }, timeout: 120000 },
  );
  const image = data.candidates?.[0]?.content?.parts?.find((part) => part.inlineData)?.inlineData;
  if (!image) throw new Error("No image was returned. Try describing it differently.");

  const url = await uploadBuffer(Buffer.from(image.data, "base64"), { resourceType: "image" });
  return { ...state, aiResponse: "Here is your image.", images: [url], artifacts: [] };
};
