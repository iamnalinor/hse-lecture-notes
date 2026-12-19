import { localDetailOf, withLocalDetail } from "../local-diagnostic.ts";
import {
  createHseRelayAccessResolver,
  type HseRelayAuthorizerOptions,
  type RelayAccess,
} from "./allowance.ts";
import {
  createAbortError,
  type HttpRequest,
  type HttpResponse,
  isProviderError,
  type Logger,
  noopLogger,
  type ProviderError,
  providerError,
  type RecycleOptions,
  type WsproxyTransport,
} from "./contract.ts";
import { mapHookError } from "./errors.ts";
import {
  createDeadlineGuard,
  createHttpResponse,
  type SerializedRequest,
  serializeRequest,
} from "./mapping.ts";
import { DEFAULT_SESSION_MAX_AGE_MS } from "./session-jar.ts";
import { createSendMarks } from "./session-pool.ts";
import { normalizeAssetsBaseUrl, normalizeRelayUrl } from "./url-safety.ts";
import { awaitWithDeadline, type DeadlineSpec, WorkerBridgeClient } from "./worker-bridge.ts";

const DEFAULT_TIMEOUT_MS = 30_000;

export type WsproxyTransportOptions = {
  /** Clean wsproxy base URL (`wss://.../v1/ejudge/ws/`) or async resolver ensuring allowance first. */
  readonly wsUrl: ((signal?: AbortSignal) => Promise<RelayAccess | string> | string) | string;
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

const withoutRetry = (error: ProviderError): ProviderError => {
  if (!error.retryable) {
    return error;
  }
  // Other requests may share this error and still have a retry available.
  const cause: unknown = error.cause;
  return withLocalDetail(
    Object.assign(new Error(error.message, { cause }), error, {
      retryable: false,
    }),
    localDetailOf(error),
  );
};

class WsproxyTransportClient implements WsproxyTransport {
  private readonly wsUrl: WsproxyTransportOptions["wsUrl"];
  private readonly assetsBaseUrl: string;
  private readonly logger: Logger;
  private readonly sessionMaxAgeMs: number;
  private readonly defaultTimeoutMs: number;
  private readonly createWorker: () => Worker;
  private bridge: null | WorkerBridgeClient = null;
  private nextId = 1;
  private readonly lifecycle = new AbortController();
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
    if (this.lifecycle.signal.aborted) {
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

  private async resolveRelay(signal: AbortSignal): Promise<RelayAccess> {
    try {
      const relay = typeof this.wsUrl === "string" ? this.wsUrl : await this.wsUrl(signal);
      return typeof relay === "string"
        ? { url: normalizeRelayUrl(relay) }
        : { ...relay, url: normalizeRelayUrl(relay.url) };
    } catch (error) {
      throw mapHookError(error, signal);
    }
  }

  private async attempt(request: SerializedRequest, wsUrl: string, spec: DeadlineSpec) {
    this.assertOpen(spec.signal);
    const current = this.ensureBridge();
    await awaitWithDeadline(current.ready, spec);
    this.assertOpen(spec.signal);
    const remainingMs = spec.deadlineAt - Date.now();
    if (remainingMs <= 0) {
      throw providerError({ kind: "timeout", retryable: true }, "request timed out", {
        timeoutMs: spec.timeoutMs,
      });
    }
    return await current.sendRequest(
      {
        type: "send",
        id: this.allocateId(),
        wsUrl,
        method: request.method,
        ...(request.isReadOnly === true && { isReadOnly: true }),
        url: request.url,
        headers: request.headers,
        // The bridge transfers the body to the worker, which detaches it here. A copy keeps
        // the serialized request intact for a replay after relay recovery.
        body: request.body === null ? null : structuredClone(request.body),
        timeoutMs: remainingMs,
      },
      spec,
    );
  }

  private async recoverRelay(
    recover: NonNullable<RelayAccess["recover"]>,
    spec: DeadlineSpec & { signal: AbortSignal },
    canReplay: boolean,
  ): Promise<boolean> {
    createDeadlineGuard({ ...spec, canRetry: canReplay }).checkActive();
    try {
      return await awaitWithDeadline(recover(spec.signal), spec);
    } catch (error) {
      const failure = mapHookError(error, spec.signal);
      throw !canReplay && isProviderError(failure) ? withoutRetry(failure) : failure;
    }
  }

  private async replay(request: SerializedRequest, wsUrl: string, spec: DeadlineSpec) {
    try {
      return await this.attempt(request, wsUrl, spec);
    } catch (error) {
      throw isProviderError(error) ? withoutRetry(error) : error;
    }
  }

  private async recoverFromRefusal({
    canReplay,
    error,
    relay,
    serialized,
    spec,
  }: {
    readonly canReplay: boolean;
    readonly error: unknown;
    readonly relay: RelayAccess;
    readonly serialized: SerializedRequest;
    readonly spec: DeadlineSpec & { signal: AbortSignal };
  }): Promise<void> {
    // CURLE_COULDNT_CONNECT also covers refused WS upgrades before any bytes reach eJudge.
    if (
      (serialized.method === "GET" && serialized.body !== null) ||
      relay.recover === undefined ||
      !isProviderError(error) ||
      error.kind !== "offline" ||
      error.cause !== "curl_7"
    ) {
      throw error;
    }
    const isRecovered = await this.recoverRelay(relay.recover.bind(relay), spec, canReplay);
    this.assertOpen(spec.signal);
    if (!isRecovered) {
      throw error;
    }
    if (!canReplay) {
      // The refreshed allowance is for a future, explicitly initiated POST.
      throw withoutRetry(error);
    }
  }

  private async sendOpen(
    request: HttpRequest,
    options: { readonly signal: AbortSignal; readonly timeoutMs: number },
  ) {
    const marks = createSendMarks(this.allocateId());
    try {
      return await this.sendOpenMeasured(request, options, marks);
    } finally {
      marks.clear();
    }
  }

  private async sendOpenMeasured(
    request: HttpRequest,
    { signal, timeoutMs }: { readonly signal: AbortSignal; readonly timeoutMs: number },
    marks: ReturnType<typeof createSendMarks>,
  ) {
    // Resolve the relay (which may open interactive Turnstile) before starting the HTTP timeout.
    const [relay, serialized] = await Promise.all([
      this.resolveRelay(signal),
      serializeRequest(request),
    ]);
    marks.markRelay();
    const spec: DeadlineSpec & { signal: AbortSignal } = {
      deadlineAt: Date.now() + timeoutMs,
      timeoutMs,
      signal,
    };
    try {
      const response = await this.attempt(serialized, relay.url, spec);
      marks.markEnd();
      return { response, canRetry: true, deadlineAt: spec.deadlineAt };
    } catch (error) {
      const canReplay = serialized.method === "GET" || request.isReadOnly === true;
      await this.recoverFromRefusal({
        canReplay,
        error,
        relay,
        serialized,
        spec,
      });
    }
    const replayDeadlineAt = Date.now() + timeoutMs;
    const response = await this.replay(serialized, relay.url, {
      deadlineAt: replayDeadlineAt,
      timeoutMs,
      signal,
    });
    marks.markEnd();
    return {
      response,
      canRetry: false,
      deadlineAt: replayDeadlineAt,
    };
  }

  warmup(): void {
    if (!this.lifecycle.signal.aborted) {
      this.ensureBridge();
    }
  }

  async send(request: HttpRequest, signal?: AbortSignal): Promise<HttpResponse> {
    this.assertOpen(signal);
    const timeoutMs = request.timeoutMs ?? this.defaultTimeoutMs;
    const operation = new AbortController();
    const signals = [this.lifecycle.signal, operation.signal];
    if (signal !== undefined) {
      signals.push(signal);
    }
    try {
      const { response, canRetry, deadlineAt } = await this.sendOpen(request, {
        timeoutMs,
        signal: AbortSignal.any(signals),
      });
      return createHttpResponse(
        response,
        createDeadlineGuard({ deadlineAt, timeoutMs, signal, canRetry }),
      );
    } catch (error) {
      this.assertOpen();
      throw error;
    } finally {
      // A deadline must also detach this consumer from any in-flight allowance check.
      operation.abort();
    }
  }

  async recycle(options?: RecycleOptions): Promise<void> {
    if (this.lifecycle.signal.aborted || this.bridge === null || this.bridge.isFailed) {
      return;
    }
    await this.bridge.recycle(this.allocateId(), options);
  }

  dispose(): void {
    if (this.lifecycle.signal.aborted) {
      return;
    }
    this.lifecycle.abort();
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
    ...options,
    wsUrl: createHseRelayAccessResolver(options),
  });
