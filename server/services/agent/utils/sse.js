const HEARTBEAT_MS = 15_000;

/**
 * Minimal Server-Sent Events writer.
 *
 * Frames look like `event: token\ndata: {"text":"Hi"}\n\n`. A comment-line
 * heartbeat keeps proxies from closing an idle connection while a long job
 * (image, PDF) runs.
 */
export const createSSE = (res) => {
  let started = false;
  let heartbeat;

  const write = (chunk) => {
    if (!res.writableEnded && !res.destroyed) res.write(chunk);
  };

  return {
    start() {
      if (started) return;
      started = true;
      res.status(200).set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no', // tell nginx not to buffer the stream
      });
      res.flushHeaders();
      heartbeat = setInterval(() => write(': keep-alive\n\n'), HEARTBEAT_MS);
      heartbeat.unref();
    },
    send(event, data = {}) {
      write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    close() {
      clearInterval(heartbeat);
      if (!res.writableEnded) res.end();
    },
  };
};
