import type { LibcurlHttpSession, LibcurlResponse, LibcurlRuntime } from "./stream-guard.ts";

import { classifyWorkerError } from "./errors.ts";
import {
  type MainToWorkerMessage,
  MainToWorkerMessageSchema,
  type SendWorkerMessage,
  type WorkerToMainMessage,
} from "./protocol.ts";
import { createSessionJar, type SessionJar } from "./session-jar.ts";
import { parseRequestOrigin, sanitizeHttpUrl } from "./url-safety.ts";

type WorkerScope = {
  readonly postMessage: (message: unknown, transfer?: Transferable[]) => void;
  readonly close: () => void;
  readonly addEventListener: (
    type: "message",
    listener: (event: MessageEvent<unknown>) => void,
  ) => void;
};

class ActiveCall {
  readonly controller = new AbortController();
  cancelReason: "abort" | "timeout" | null = null;

  cancel(reason: "abort" | "timeout"): void {
    if (this.cancelReason !== null) {
      return;
    }
    this.cancelReason = reason;
    this.controller.abort();
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isLibcurlRuntime = (value: unknown): value is LibcurlRuntime =>
  isRecord(value) &&
  typeof value["load_wasm"] === "function" &&
  typeof value["set_websocket"] === "function" &&
  typeof value["HTTPSession"] === "function";

const extractLibcurl = (mod: unknown): LibcurlRuntime => {
  if (isRecord(mod) && isLibcurlRuntime(mod["libcurl"])) {
    return mod["libcurl"];
  }
  throw new Error("Invalid libcurl module export");
};

const isWorkerScope = (value: unknown): value is WorkerScope =>
  isRecord(value) &&
  typeof value["postMessage"] === "function" &&
  typeof value["close"] === "function" &&
  typeof value["addEventListener"] === "function";

const extractHeaders = (response: LibcurlResponse): [string, string][] =>
  response.raw_headers === undefined
    ? [...response.headers.entries()]
    : response.raw_headers.map(([name, value]): [string, string] => [name, value]);

const hasSetCookieHeader = (headers: readonly [string, string][]): boolean =>
  headers.some(([name]) => name.toLowerCase() === "set-cookie");

/**
libcurl.js schedules `remove_request_now` (`curl_easy_cleanup`, which flushes `CURLOPT_COOKIEJAR`
to MEMFS) via `setTimeout(..., 1)`. Waiting one macrotask when `Set-Cookie` arrived ensures the
cookie jar file is written before the next request or session export reads it.
*/
const flushCookieJar = async (): Promise<void> => {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 5);
  });
};

const fetchCompletedResponse = async (
  session: LibcurlHttpSession,
  message: SendWorkerMessage,
  signal: AbortSignal,
): Promise<{
  readonly status: number;
  readonly url: string;
  readonly headers: [string, string][];
  readonly body: ArrayBuffer;
  readonly exportedCookies?: string;
}> => {
  const response = await session.fetch(message.url, {
    method: message.method,
    headers: Object.fromEntries(message.headers),
    ...(message.body !== null && { body: new Uint8Array(message.body) }),
    redirect: "manual",
    signal,
  });
  const body = await response.arrayBuffer();
  if (signal.aborted) {
    throw new Error("The operation was aborted.");
  }
  const headers = extractHeaders(response);
  let exportedCookies: string | undefined;
  if (hasSetCookieHeader(headers)) {
    await flushCookieJar();
    exportedCookies = session.export_cookies();
  }
  return {
    status: response.status,
    url: sanitizeHttpUrl(response.url ?? "", message.url),
    headers,
    body,
    ...(exportedCookies !== undefined && { exportedCookies }),
  };
};

const loadRuntime = async (assetsBaseUrl: string): Promise<LibcurlRuntime> => {
  const moduleUrl = new URL("libcurl.mjs", assetsBaseUrl).href;
  const wasmUrl = new URL("libcurl.wasm", assetsBaseUrl).href;
  const imported: unknown = await import(/* @vite-ignore */ moduleUrl);
  const libcurl = extractLibcurl(imported);
  // Silence all libcurl.js console output before loading WASM so URLs and credentials never leak.
  libcurl.stdout = () => undefined;
  libcurl.stderr = () => undefined;
  libcurl.logger = () => undefined;
  libcurl.transport = "wsproxy";
  await libcurl.load_wasm(wasmUrl);
  return libcurl;
};

class WsproxyWorkerRuntime {
  private readonly scope: WorkerScope;
  private readonly activeCalls = new Map<number, ActiveCall>();
  private jar: null | SessionJar = null;

  constructor(scope: WorkerScope) {
    this.scope = scope;
  }

  private post(message: WorkerToMainMessage, transfer?: Transferable[]): void {
    if (transfer !== undefined && transfer.length > 0) {
      this.scope.postMessage(message, transfer);
    } else {
      this.scope.postMessage(message);
    }
  }

  private dispatch(message: MainToWorkerMessage): void {
    switch (message.type) {
      case "init": {
        void this.handleInit(message.assetsBaseUrl, message.sessionMaxAgeMs);
        break;
      }
      case "send": {
        void this.handleSend(message);
        break;
      }
      case "cancel": {
        this.activeCalls.get(message.id)?.cancel(message.reason);
        break;
      }
      case "recycle": {
        this.jar?.recycle(message.origin, message.clearCookies);
        this.post({ type: "recycled", id: message.id });
        break;
      }
      case "dispose": {
        this.handleDispose();
        break;
      }
    }
  }

  private async handleInit(assetsBaseUrl: string, sessionMaxAgeMs: number): Promise<void> {
    try {
      const runtime = await loadRuntime(assetsBaseUrl);
      this.jar = createSessionJar({ runtime, sessionMaxAgeMs });
      this.post({ type: "ready" });
    } catch {
      this.post({ type: "initError", reason: "wasm_load_failed" });
    }
  }

  private async executeRequest(message: SendWorkerMessage, call: ActiveCall): Promise<void> {
    if (this.jar === null) {
      this.post({
        type: "error",
        id: message.id,
        errorKind: "offline",
        retryable: true,
        curlCode: null,
        reason: "worker_not_ready",
      });
      return;
    }
    const origin = parseRequestOrigin(message.url);
    const lease = await this.jar.acquire(origin, message.wsUrl, {
      method: message.method,
      signal: call.controller.signal,
    });
    let exportedCookies: string | undefined;
    try {
      const completed = await fetchCompletedResponse(
        lease.session,
        message,
        call.controller.signal,
      );
      exportedCookies = completed.exportedCookies;
      this.post(
        {
          type: "response",
          id: message.id,
          status: completed.status,
          url: completed.url,
          headers: completed.headers,
          body: completed.body,
        },
        [completed.body],
      );
    } finally {
      lease.release(exportedCookies);
    }
  }

  private startRequestTimer(
    call: ActiveCall,
    timeoutMs: null | number,
  ): null | ReturnType<typeof setTimeout> {
    if (timeoutMs === null) {
      return null;
    }
    return setTimeout(() => {
      call.cancel("timeout");
    }, timeoutMs);
  }

  private async handleSend(message: SendWorkerMessage): Promise<void> {
    const call = new ActiveCall();
    this.activeCalls.set(message.id, call);
    const timer = this.startRequestTimer(call, message.timeoutMs);
    try {
      await this.executeRequest(message, call);
    } catch (error) {
      const classified = classifyWorkerError(error, call.cancelReason);
      this.post({
        type: "error",
        id: message.id,
        errorKind: classified.errorKind,
        retryable: classified.retryable,
        curlCode: classified.curlCode,
        reason: classified.reason,
      });
    } finally {
      if (timer !== null) {
        clearTimeout(timer);
      }
      this.activeCalls.delete(message.id);
    }
  }

  private handleDispose(): void {
    for (const call of this.activeCalls.values()) {
      call.cancel("abort");
    }
    this.activeCalls.clear();
    this.jar?.dispose();
    this.jar = null;
    this.scope.close();
  }

  start(): void {
    this.scope.addEventListener("message", (event) => {
      const parsed = MainToWorkerMessageSchema.safeParse(event.data);
      if (parsed.success) {
        this.dispatch(parsed.data);
      }
    });
  }
}

const globalScope: unknown = globalThis;
const isDedicatedWorker = !("document" in globalThis);
if (isDedicatedWorker && isWorkerScope(globalScope)) {
  new WsproxyWorkerRuntime(globalScope).start();
}
