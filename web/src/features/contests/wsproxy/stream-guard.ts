import { createAbortError } from "./contract.ts";
import { CurlTransferError } from "./errors.ts";

export type LibcurlResponse = {
  readonly status: number;
  readonly url?: string;
  readonly headers: Headers;
  readonly raw_headers?: readonly (readonly [string, string])[];
  readonly arrayBuffer: () => Promise<ArrayBuffer>;
};

export type LibcurlFetchInit = {
  readonly method: "GET" | "POST";
  readonly headers?: Record<string, string>;
  readonly body?: Uint8Array;
  readonly redirect: "manual";
  readonly signal?: AbortSignal;
};

type CreateRequestFn = (
  ...args: readonly [
    url: string,
    onData: (chunk: Uint8Array) => void,
    onEnd: (error: number) => void,
    onHeaders: (chunk: Uint8Array) => void,
  ]
) => number;

type StreamResponseFn = (
  ...args: readonly [
    url: string,
    headersCallback: (stream: ReadableStream<Uint8Array>) => void,
    endCallback: (error: number) => void,
    abortSignal?: AbortSignal,
  ]
) => unknown;

export type LibcurlHttpSession = {
  fetch: (url: string, init?: LibcurlFetchInit) => Promise<LibcurlResponse>;
  export_cookies: () => string;
  close: () => void;
  create_request?: CreateRequestFn;
  stream_response?: StreamResponseFn;
  // Internal lifecycle hooks in the pinned libcurl.js 0.7.5 runtime.
  last_request_id?: number;
  end_callback?: (requestId: number, error: number) => void;
  remove_request?: (handle: number) => void;
  remove_request_now?: (handle: number) => void;
  event_loop?: null | ReturnType<typeof setInterval>;
};

export type LibcurlRuntime = {
  transport: string;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  logger: (type: string, text: string) => void;
  load_wasm: (wasmUrl: string) => Promise<void> | undefined;
  set_websocket: (url: string) => void;
  readonly HTTPSession: {
    new (options?: {
      readonly enable_cookies?: boolean;
      readonly cookie_jar?: string;
    }): LibcurlHttpSession;
    create_response?: (
      body: null | ReadableStream<Uint8Array>,
      info: { status: number },
    ) => LibcurlResponse;
  };
};

const finishStream = (
  controller: ReadableStreamDefaultController<Uint8Array> | undefined,
  error: number,
): void => {
  if (controller === undefined) {
    return;
  }
  try {
    if (error > 0) {
      controller.error(new CurlTransferError(error));
    } else if (error === -1) {
      controller.error(createAbortError());
    } else {
      controller.close();
    }
  } catch {
    // Stream controller may already be closed or errored by a concurrent abort.
  }
};

type StreamWiring = {
  readonly createRequest: CreateRequestFn;
  readonly cancelRequest: (onEnd: (error: number) => void) => void;
  readonly url: string;
  readonly headersCallback: (stream: ReadableStream<Uint8Array>) => void;
  readonly endCallback: (error: number) => void;
  readonly abortSignal?: AbortSignal;
};

const createTrackedStream = (wiring: StreamWiring): unknown => {
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  let isSettled = false;
  let hasHeaders = false;
  const stream = new ReadableStream<Uint8Array>({
    start: (ctrl) => {
      controller = ctrl;
    },
  });

  const onAbort = (): void => {
    if (isSettled) {
      return;
    }
    wiring.cancelRequest(onEnd);
  };

  const onEnd = (error: number): void => {
    if (isSettled) {
      return;
    }
    isSettled = true;
    wiring.abortSignal?.removeEventListener("abort", onAbort);
    if (!hasHeaders && error === 0) {
      hasHeaders = true;
      wiring.headersCallback(stream);
    }
    finishStream(controller, error);
    wiring.endCallback(error);
  };

  const onData = (chunk: Uint8Array): void => {
    if (isSettled) {
      return;
    }
    if (!hasHeaders) {
      hasHeaders = true;
      wiring.headersCallback(stream);
    }
    try {
      controller?.enqueue(chunk);
    } catch {
      queueMicrotask(onAbort);
    }
  };

  if (wiring.abortSignal?.aborted === true) {
    queueMicrotask(onAbort);
  } else {
    wiring.abortSignal?.addEventListener("abort", onAbort, { once: true });
  }
  return wiring.createRequest(wiring.url, onData, onEnd, () => undefined);
};

/**
Stock libcurl.js 0.7.5 closes the ReadableStream even when `end_callback` reports a non-zero
CURLcode after headers arrived (turning mid-body disconnects into silent EOF). Attaching this
wrapper to each `HTTPSession` instance propagates mid-body errors and `AbortError` accurately
without modifying the distributed LGPLv3 runtime files.
*/
export const attachSafeStreamResponse = (session: LibcurlHttpSession): void => {
  const createRequest = session.create_request;
  if (typeof createRequest !== "function") {
    return;
  }
  const boundCreate = createRequest.bind(session);
  const removeNow = session.remove_request_now?.bind(session);
  if (removeNow !== undefined) {
    const close = session.close.bind(session);
    Object.assign(session, {
      // Cleanup must run after the WASM callback returns and before a later transfer or close.
      remove_request: (handle: number) => {
        queueMicrotask(() => {
          removeNow(handle);
        });
      },
      close: () => {
        const { event_loop: eventLoop } = session;
        if (eventLoop !== undefined && eventLoop !== null) {
          clearInterval(eventLoop);
          Object.assign(session, { event_loop: null });
        }
        close();
      },
    });
  }
  const safeStream: StreamResponseFn = (...args) => {
    const [url, headersCallback, endCallback, abortSignal] = args;
    const requestId = session.last_request_id;
    return createTrackedStream({
      createRequest: boundCreate,
      cancelRequest: (onEnd) => {
        if (requestId === undefined || session.end_callback === undefined) {
          onEnd(-1);
        } else {
          session.end_callback(requestId, -1);
        }
      },
      url,
      headersCallback,
      endCallback,
      ...(abortSignal !== undefined && { abortSignal }),
    });
  };
  Object.defineProperty(session, "stream_response", {
    configurable: true,
    writable: true,
    value: safeStream,
  });
};

// Fetch disallows a body for 304. Preserve the stock conversion of metadata and raw headers.
export const supportBodylessResponses = (runtime: LibcurlRuntime): void => {
  const sessionClass = runtime.HTTPSession;
  const createResponse = sessionClass.create_response;
  if (createResponse !== undefined) {
    sessionClass.create_response = (body, info) =>
      createResponse.call(sessionClass, info.status === 304 ? null : body, info);
  }
};

export class ManagedSession {
  private isClosed = false;
  private isRetired = false;
  readonly session: LibcurlHttpSession;
  readonly createdAt: number;
  inFlight = 0;

  constructor(session: LibcurlHttpSession, createdAt: number) {
    this.session = session;
    this.createdAt = createdAt;
  }

  private closeNow(): void {
    if (this.isClosed) {
      return;
    }
    this.isClosed = true;
    try {
      this.session.close();
    } catch {
      // Ignore close errors if the underlying session was already torn down.
    }
  }

  acquireSlot(): void {
    this.inFlight += 1;
  }

  releaseSlot(): boolean {
    this.inFlight -= 1;
    if (!this.isRetired || this.inFlight > 0) {
      return false;
    }
    this.closeNow();
    return true;
  }

  retire(): boolean {
    this.isRetired = true;
    if (this.inFlight > 0) {
      return false;
    }
    this.closeNow();
    return true;
  }

  forceClose(): void {
    this.isRetired = true;
    this.inFlight = 0;
    this.closeNow();
  }
}
