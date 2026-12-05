const BODY_IDLE_MS = 30_000;

/** Keep the connection alive while chunks arrive, and propagate stalls to the consumer. */
const timedBody = (
  body: ReadableStream<Uint8Array>,
  abort: () => void,
): ReadableStream<Uint8Array> => {
  const reader = body.getReader();
  return new ReadableStream({
    cancel: async (reason: unknown) => {
      await reader.cancel(reason);
    },
    pull: async (stream) => {
      const timer = setTimeout(abort, BODY_IDLE_MS);
      try {
        const chunk = await reader.read();
        if (chunk.done) {
          stream.close();
        } else {
          stream.enqueue(chunk.value);
        }
      } finally {
        clearTimeout(timer);
      }
    },
  });
};

export const fetchWithTimeouts = async (
  url: string,
  init: RequestInit,
  headerTimeoutMs: number,
): Promise<Response> => {
  const controller = new AbortController();
  const abort = (): void => {
    controller.abort();
  };
  const timer = setTimeout(abort, headerTimeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    return !response.ok || response.body === null
      ? response
      : new Response(timedBody(response.body, abort), response);
  } finally {
    clearTimeout(timer);
  }
};
