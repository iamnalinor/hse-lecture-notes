import { markFetchFailure } from "#web/domain/failure.ts";

const BODY_IDLE_MS = 30_000;

/** Keep the connection alive while chunks arrive, and propagate stalls to the consumer. */
const timedBody = (
  body: ReadableStream<Uint8Array>,
  abort: () => void,
  detach: () => void,
): ReadableStream<Uint8Array> => {
  const reader = body.getReader();
  return new ReadableStream({
    cancel: async (reason: unknown) => {
      detach();
      await reader.cancel(reason);
    },
    pull: async (stream) => {
      const timer = setTimeout(abort, BODY_IDLE_MS);
      try {
        const chunk = await reader.read();
        if (chunk.done) {
          detach();
          stream.close();
        } else {
          stream.enqueue(chunk.value);
        }
      } catch (error) {
        detach();
        markFetchFailure(error);
        stream.error(error);
      } finally {
        clearTimeout(timer);
      }
    },
  });
};

/** Older Safari versions support AbortController but do not have AbortSignal.any. */
const followCaller = (controller: AbortController, caller: RequestInit["signal"]) => {
  const cancel = (): void => {
    controller.abort(caller?.reason);
  };
  if (caller?.aborted === true) {
    cancel();
  } else {
    caller?.addEventListener("abort", cancel, { once: true });
  }
  return () => caller?.removeEventListener("abort", cancel);
};

/** Stop waiting for headers without imposing a deadline on a progressing response body. */
export const fetchHeaders = async (
  url: string,
  init: Omit<RequestInit, "signal">,
  {
    headerTimeoutMs,
    controller = new AbortController(),
  }: { readonly headerTimeoutMs: number; readonly controller?: AbortController },
): Promise<Response> => {
  const timer = setTimeout(() => {
    controller.abort();
  }, headerTimeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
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
  const detach = followCaller(controller, init.signal);
  try {
    const response = await fetchHeaders(url, init, { headerTimeoutMs, controller });
    if (response.body === null || (!response.ok && (init.signal ?? null) === null)) {
      detach();
      return response;
    }
    return new Response(timedBody(response.body, abort, detach), response);
  } catch (error) {
    detach();
    markFetchFailure(error);
    throw error;
  }
};
