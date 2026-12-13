import { exceptionText } from "../local-diagnostic.ts";
import { classifyWorkerError } from "./errors.ts";
import {
  type MainToWorkerMessage,
  MainToWorkerMessageSchema,
  type SendWorkerMessage,
  type WorkerToMainMessage,
} from "./protocol.ts";
import { createSessionJar, type SessionJar, type SessionLease } from "./session-jar.ts";
import {
  type LibcurlResponse,
  type LibcurlRuntime,
  supportBodylessResponses,
} from "./stream-guard.ts";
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

export const fetchCompletedResponse = async (
  lease: SessionLease,
  message: SendWorkerMessage,
  signal: AbortSignal,
): Promise<{
  readonly status: number;
  readonly url: string;
  readonly headers: [string, string][];
  readonly body: ArrayBuffer;
}> => {
  let shouldSaveCookies = false;
  try {
    signal.throwIfAborted();
    const response = await lease.session.fetch(message.url, {
      method: message.method,
      headers: Object.fromEntries(message.headers),
      ...(message.body !== null && { body: new Uint8Array(message.body) }),
      redirect: "manual",
      signal,
    });
    const headers = extractHeaders(response);
    shouldSaveCookies = hasSetCookieHeader(headers);
    const body = await response.arrayBuffer();
    signal.throwIfAborted();
    return {
      status: response.status,
      url: sanitizeHttpUrl(response.url ?? "", message.url),
      headers,
      body,
    };
  } finally {
    let exportedCookies: string | undefined;
    try {
      if (shouldSaveCookies) {
        // libcurl can update cookies before a body failure. The queued request cleanup flushes the jar.
        await Promise.resolve();
        exportedCookies = lease.session.export_cookies();
      }
    } finally {
      lease.release(exportedCookies);
    }
  }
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
  supportBodylessResponses(libcurl);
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
    } catch (error) {
      this.post({
        type: "initError",
        reason: "wasm_load_failed",
        diagnostic: exceptionText(error),
      });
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
      isReadOnly: message.isReadOnly === true,
      signal: call.controller.signal,
    });
    const completed = await fetchCompletedResponse(lease, message, call.controller.signal);
    this.post({ type: "response", id: message.id, ...completed }, [completed.body]);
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
        ...(classified.reason === "transport_error" && { diagnostic: exceptionText(error) }),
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
