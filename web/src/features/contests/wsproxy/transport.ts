import { createHseRelayUrlResolver, type HseRelayAuthorizerOptions } from "./allowance.ts";
import {
  createAbortError,
  type HttpRequest,
  type HttpResponse,
  type Logger,
  noopLogger,
  providerError,
  type RecycleOptions,
  type WsproxyTransport,
} from "./contract.ts";
import { mapHookError } from "./errors.ts";
import { createDeadlineGuard, createHttpResponse, serializeRequest } from "./mapping.ts";
import { DEFAULT_SESSION_MAX_AGE_MS } from "./session-jar.ts";
import { normalizeAssetsBaseUrl, normalizeRelayUrl } from "./url-safety.ts";
import { awaitWithDeadline, type DeadlineSpec, WorkerBridgeClient } from "./worker-bridge.ts";

const DEFAULT_TIMEOUT_MS = 30_000;

export type WsproxyTransportOptions = {
  /** Clean wsproxy base URL (`wss://.../v1/ejudge/ws/`) or async resolver ensuring allowance first. */
  readonly wsUrl: ((signal?: AbortSignal) => Promise<string> | string) | string;
  /** Public base URL serving unmodified `libcurl.mjs` and `libcurl.wasm`. */
  readonly assetsBaseUrl: string;
  readonly logger?: Logger;
  /** Preventive session recycle age in ms below the 90s relay lifetime ceiling. */
  readonly sessionMaxAgeMs?: number;
  readonly defaultTimeoutMs?: number;
  /** Worker factory override for unit tests. */
  readonly createWorker?: () => Worker;
};

const defaultCreateWorker = (): Worker =>
  new Worker(new URL("worker.ts", import.meta.url), { type: "module" });

class WsproxyTransportClient implements WsproxyTransport {
  private readonly wsUrl: WsproxyTransportOptions["wsUrl"];
  private readonly assetsBaseUrl: string;
  private readonly logger: Logger;
  private readonly sessionMaxAgeMs: number;
  private readonly defaultTimeoutMs: number;
  private readonly createWorker: () => Worker;
  private bridge: null | WorkerBridgeClient = null;
  private nextId = 1;
  private isDisposed = false;
  readonly kind = "wsproxy" as const;

  constructor(options: WsproxyTransportOptions) {
    this.wsUrl = options.wsUrl;
    this.logger = options.logger ?? noopLogger;
    this.sessionMaxAgeMs = options.sessionMaxAgeMs ?? DEFAULT_SESSION_MAX_AGE_MS;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.createWorker = options.createWorker ?? defaultCreateWorker;
    const pageHref = typeof globalThis.location === "object" ? globalThis.location.href : undefined;
    this.assetsBaseUrl = normalizeAssetsBaseUrl(options.assetsBaseUrl, pageHref);
  }

  private assertOpen(signal?: AbortSignal): void {
    if (this.isDisposed) {
      throw providerError({ kind: "offline", retryable: false }, "transport disposed", {
        reason: "transport_disposed",
      });
    }
    if (signal?.aborted === true) {
      throw createAbortError();
    }
  }

  private allocateId(): number {
    const id = this.nextId;
    this.nextId += 1;
    return id;
  }

  private ensureBridge(): WorkerBridgeClient {
    if (this.bridge !== null && !this.bridge.isFailed) {
      return this.bridge;
    }
    const created = new WorkerBridgeClient({
      assetsBaseUrl: this.assetsBaseUrl,
      sessionMaxAgeMs: this.sessionMaxAgeMs,
      logger: this.logger,
      createWorker: this.createWorker,
      onFailed: (failed) => {
        if (this.bridge === failed) {
          this.bridge = null;
        }
      },
    });
    created.start();
    this.bridge = created;
    return created;
  }

  private async resolveWsUrl(signal?: AbortSignal): Promise<string> {
    if (typeof this.wsUrl === "string") {
      return normalizeRelayUrl(this.wsUrl);
    }
    try {
      return normalizeRelayUrl(await this.wsUrl(signal));
    } catch (error) {
      throw mapHookError(error, signal);
    }
  }

  async send(request: HttpRequest, signal?: AbortSignal): Promise<HttpResponse> {
    this.assertOpen(signal);
    const timeoutMs = request.timeoutMs ?? this.defaultTimeoutMs;
    const deadlineAt = Date.now() + timeoutMs;
    const spec: DeadlineSpec = {
      deadlineAt,
      timeoutMs,
      ...(signal !== undefined && { signal }),
    };
    const [wsUrl, serialized] = await awaitWithDeadline(
      Promise.all([this.resolveWsUrl(signal), serializeRequest(request)]),
      spec,
    );
    const current = this.ensureBridge();
    await awaitWithDeadline(current.ready, spec);
    const remainingMs = Math.max(1, deadlineAt - Date.now());
    const id = this.allocateId();
    const response = await current.sendRequest(
      {
        type: "send",
        id,
        wsUrl,
        method: serialized.method,
        url: serialized.url,
        headers: serialized.headers,
        body: serialized.body,
        timeoutMs: remainingMs,
      },
      spec,
    );
    return createHttpResponse(response, createDeadlineGuard(deadlineAt, timeoutMs, signal));
  }

  async recycle(options?: RecycleOptions): Promise<void> {
    if (this.isDisposed || this.bridge === null || this.bridge.isFailed) {
      return;
    }
    await this.bridge.recycle(this.allocateId(), options);
  }

  dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this.isDisposed = true;
    const current = this.bridge;
    this.bridge = null;
    current?.dispose();
  }
}

export const createWsproxyTransport = (options: WsproxyTransportOptions): WsproxyTransport =>
  new WsproxyTransportClient(options);

export type HseWsproxyTransportOptions = HseRelayAuthorizerOptions &
  Omit<WsproxyTransportOptions, "wsUrl">;

/** Creates a wsproxy Transport wired to HSE's Turnstile allowance cookie flow and relay route. */
export const createHseWsproxyTransport = (options: HseWsproxyTransportOptions): WsproxyTransport =>
  createWsproxyTransport({
    wsUrl: createHseRelayUrlResolver({
      hooks: options.hooks,
      ...(options.apiUrl !== undefined && { apiUrl: options.apiUrl }),
      ...(options.onChecking !== undefined && { onChecking: options.onChecking }),
    }),
    assetsBaseUrl: options.assetsBaseUrl,
    ...(options.logger !== undefined && { logger: options.logger }),
    ...(options.sessionMaxAgeMs !== undefined && { sessionMaxAgeMs: options.sessionMaxAgeMs }),
    ...(options.defaultTimeoutMs !== undefined && { defaultTimeoutMs: options.defaultTimeoutMs }),
    ...(options.createWorker !== undefined && { createWorker: options.createWorker }),
  });
