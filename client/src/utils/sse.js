/**
 * Incremental Server-Sent Events parser.
 *
 * Network chunks can split a frame anywhere, so bytes are buffered until a
 * blank line completes a frame. Comment lines (": keep-alive") are ignored;
 * multi-line `data:` fields are joined with "\n" as the spec says.
 */
export const createSSEParser = (onEvent) => {
  let buffer = "";

  const handleFrame = (frame) => {
    let event = "message";
    const data = [];
    for (const line of frame.split(/\r?\n/)) {
      if (!line || line.startsWith(":")) continue;
      const separator = line.indexOf(":");
      const field = separator === -1 ? line : line.slice(0, separator);
      const value = separator === -1 ? "" : line.slice(separator + 1).replace(/^ /, "");
      if (field === "event") event = value;
      else if (field === "data") data.push(value);
    }
    if (!data.length) return;
    const raw = data.join("\n");
    try {
      onEvent({ event, data: JSON.parse(raw) });
    } catch {
      onEvent({ event, data: raw });
    }
  };

  return {
    push(chunk) {
      buffer += chunk;
      let match;
      while ((match = /\r?\n\r?\n/.exec(buffer))) {
        handleFrame(buffer.slice(0, match.index));
        buffer = buffer.slice(match.index + match[0].length);
      }
    },
  };
};
