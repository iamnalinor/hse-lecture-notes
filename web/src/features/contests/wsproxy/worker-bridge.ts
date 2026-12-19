import { withLocalDetail } from "../local-diagnostic.ts";
import { createAbortError, type Logger, providerError, type RecycleOptions } from "./contract.ts";
import { errorFromWorkerFrame } from "./errors.ts";
import {
  type MainToWorkerMessage,
  type SendWorkerMessage,
  type WorkerResponseMessage,
  type WorkerToMainMessage,
  WorkerToMainMessageSchema,
} from "./protocol.ts";

export type DeadlineSpec = {
  readonly deadlineAt: number;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
};

type PendingRequest = {
  readonly resolve: (value: WorkerResponseMessage) => void;
  readonly reject: (reason: Error) => void;
  readonly timeoutMs: number;
};

type PendingRecycle = {
  readonly resolve: (value: undefined) => void;
  readonly reject: (reason: Error) => void;
};

const postToWorker = (
  worker: Worker,
  message: MainToWorkerMessage,
  transfer?: Transferable[],
): void => {
  if (transfer !== undefined && transfer.length > 0) {
    worker.postMessage(message, transfer);
  } else {
    worker.postMessage(message);
  }
};

export const awaitWithDeadline = async <T>(work: Promise<T>, spec: DeadlineSpec): Promise<T> => {
  if (spec.signal?.aborted === true) {
    return await Promise.race([Promise.reject(createAbortError()), work]);
  }
  const remainingMs = spec.deadlineAt - Date.now();
  if (remainingMs <= 0) {
    const timeout = providerError({ kind: "timeout", retryable: true }, "request timed out", {
      timeoutMs: spec.timeoutMs,
    });
    return await Promise.race([Promise.reject(timeout), work]);
  }
  const { promise: guard, reject } = Promise.withResolvers<never>();
  const onAbort = (): void => {
    reject(createAbortError());
  };
  const timer = setTimeout(() => {
    reject(
      providerError({ kind: "timeout", retryable: true }, "request timed out", {
        timeoutMs: spec.timeoutMs,
      }),
    );
  }, remainingMs);
  spec.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    return await Promise.race([work, guard]);
  } finally {
    clearTimeout(timer);
    spec.signal?.removeEventListener("abort", onAbort);
  }
};

export type WorkerBridgeConfig = {
  readonly assetsBaseUrl: string;
  readonly sessionMaxAgeMs: number;
  readonly logger: Logger;
  readonly createWorker: () => Worker;
  readonly onFailed: (bridge: WorkerBridgeClient) => void;
};

export class WorkerBridgeClient {
  private readonly worker: Worker;
  private readonly assetsBaseUrl: string;
  private readonly sessionMaxAgeMs: number;
  private readonly logger: Logger;
  private readonly onFailed: (bridge: WorkerBridgeClient) => void;
  private readonly pendingRequests = new Map<number, PendingRequest>();
  private readonly pendingRecycles = new Map<number, PendingRecycle>();
  private readonly resolveReady: (value: undefined) => void;
  private readonly rejectReady: (error: Error) => void;
  private failure: Error | null = null;
  readonly ready: Promise<undefined>;

  constructor(config: WorkerBridgeConfig) {
    this.worker = config.createWorker();
    this.assetsBaseUrl = config.assetsBaseUrl;
    this.sessionMaxAgeMs = config.sessionMaxAgeMs;
    this.logger = config.logger;
    this.onFailed = config.onFailed;
    const readyControl = Promise.withResolvers<undefined>();
    this.ready = readyControl.promise;
    this.resolveReady = readyControl.resolve;
    this.rejectReady = readyControl.reject;
  }

  private async swallowIdleReadyRejection(): Promise<void> {
    try {
      await this.ready;
    } catch {
      // Callers observe the rejection directly when awaiting `ready`.
    }
  }

  private bindEvents(): void {
    this.worker.addEventListener("message", (event: MessageEvent<unknown>) => {
      this.handleMessage(event.data);
    });
    this.worker.addEventListener("error", () => {
      this.fail("worker_crashed", true);
    });
    this.worker.addEventListener("messageerror", () => {
      this.fail("worker_message_error", true);
    });
  }

  private handleMessage(raw: unknown): void {
    const parsed = WorkerToMainMessageSchema.safeParse(raw);
    if (!parsed.success) {
      this.logger.warn("wsproxy.invalid_worker_message");
      return;
    }
    this.routeMessage(parsed.data);
  }

  private routeMessage(message: WorkerToMainMessage): void {
    switch (message.type) {
      case "ready": {
        this.resolveReady(undefined);
        return;
      }
      case "initError": {
        this.fail(message.reason, false, message.diagnostic);
        return;
      }
      case "response": {
        this.settleResponse(message);
        return;
      }
      case "error": {
        this.settleError(message);
        return;
      }
      case "recycled": {
        const pending = this.pendingRecycles.get(message.id);
        this.pendingRecycles.delete(message.id);
        pending?.resolve(undefined);
        return;
      }
      case "log": {
        this.logger[message.level](message.message, message.fields);
      }
    }
  }

  private settleResponse(message: WorkerResponseMessage): void {
    const pending = this.pendingRequests.get(message.id);
    this.pendingRequests.delete(message.id);
    pending?.resolve(message);
  }

  private settleError(message: Extract<WorkerToMainMessage, { readonly type: "error" }>): void {
    const pending = this.pendingRequests.get(message.id);
    this.pendingRequests.delete(message.id);
    if (pending === undefined) {
      return;
    }
    pending.reject(
      errorFromWorkerFrame({
        errorKind: message.errorKind,
        retryable: message.retryable,
        reason: message.reason,
        diagnostic: message.diagnostic,
        ...(message.errorKind === "timeout" && { timeoutMs: pending.timeoutMs }),
      }),
    );
  }

  private fail(reason: string, isRetryable: boolean, diagnostic?: string): void {
    if (this.isFailed) {
      return;
    }
    const error = withLocalDetail(
      providerError({ kind: "offline", retryable: isRetryable }, reason, { reason }),
      diagnostic,
    );
    this.failure = error;
    this.rejectReady(error);
    this.onFailed(this);
    for (const pending of this.pendingRequests.values()) {
      pending.reject(error);
    }
    for (const pending of this.pendingRecycles.values()) {
      pending.reject(error);
    }
    this.pendingRequests.clear();
    this.pendingRecycles.clear();
    try {
      this.worker.terminate();
    } catch {
      // Ignore termination failures on an already-closed worker.
    }
  }

  get isFailed(): boolean {
    return this.failure !== null;
  }

  start(): void {
    void this.swallowIdleReadyRejection();
    this.bindEvents();
    postToWorker(this.worker, {
      type: "init",
      assetsBaseUrl: this.assetsBaseUrl,
      sessionMaxAgeMs: this.sessionMaxAgeMs,
    });
  }

  async sendRequest(
    message: SendWorkerMessage,
    spec: DeadlineSpec,
  ): Promise<WorkerResponseMessage> {
    if (this.failure !== null) {
      throw this.failure;
    }
    const { promise, resolve, reject } = Promise.withResolvers<WorkerResponseMessage>();
    this.pendingRequests.set(message.id, { resolve, reject, timeoutMs: spec.timeoutMs });
    const transfer = message.body === null ? undefined : [message.body];
    try {
      postToWorker(this.worker, message, transfer);
    } catch (error) {
      this.pendingRequests.delete(message.id);
      throw error;
    }
    try {
      return await awaitWithDeadline(promise, spec);
    } catch (error) {
      if (this.pendingRequests.delete(message.id) && !this.isFailed) {
        const reason = spec.signal?.aborted === true ? "abort" : "timeout";
        postToWorker(this.worker, { type: "cancel", id: message.id, reason });
      }
      throw error;
    }
  }

  async recycle(id: number, options?: RecycleOptions): Promise<void> {
    await this.ready;
    if (this.failure !== null) {
      throw this.failure;
    }
    const { promise, resolve, reject } = Promise.withResolvers<undefined>();
    this.pendingRecycles.set(id, { resolve, reject });
    postToWorker(this.worker, {
      type: "recycle",
      id,
      origin: options?.origin ?? null,
      clearCookies: options?.clearCookies ?? false,
    });
    await promise;
  }

  dispose(): void {
    try {
      postToWorker(this.worker, { type: "dispose" });
    } catch {
      // Ignore postMessage failure if the worker has already exited.
    }
    this.fail("transport_disposed", false);
  }
}
