import { createAbortError } from "./contract.ts";
import {
  attachSafeStreamResponse,
  type LibcurlHttpSession,
  type LibcurlRuntime,
  ManagedSession,
} from "./stream-guard.ts";

// Keep sessions below the 90s server relay lifetime so pooled sockets rotate proactively.
export const DEFAULT_SESSION_MAX_AGE_MS = 75_000;
const SWEEP_INTERVAL_MS = 15_000;

export type AcquireOptions = {
  readonly method?: "GET" | "POST";
  readonly signal?: AbortSignal;
};

export type SessionLease = {
  readonly session: LibcurlHttpSession;
  readonly release: (exportedCookies?: string) => void;
};

export type SessionJarOptions = {
  readonly runtime: LibcurlRuntime;
  readonly sessionMaxAgeMs?: number;
  readonly now?: () => number;
};

export type SessionJar = {
  readonly acquire: (
    origin: string,
    wsUrl: string,
    options?: AcquireOptions,
  ) => Promise<SessionLease>;
  readonly recycle: (origin: null | string, shouldClearCookies: boolean) => void;
  readonly dispose: () => void;
  readonly activeCount: () => number;
};

class SessionJarManager implements SessionJar {
  private readonly runtime: LibcurlRuntime;
  private readonly maxAgeMs: number;
  private readonly now: () => number;
  private readonly activeByOrigin = new Map<string, ManagedSession>();
  private readonly cookiesByOrigin = new Map<string, string>();
  private readonly retired = new Set<ManagedSession>();
  private readonly drainWaiters = new Set<() => void>();
  private currentWsUrl: null | string = null;
  private totalInFlight = 0;
  private switchingWs: null | Promise<void> = null;
  private sweepTimer: null | ReturnType<typeof setInterval> = null;
  private isDisposed = false;

  constructor(options: SessionJarOptions) {
    this.runtime = options.runtime;
    this.maxAgeMs = options.sessionMaxAgeMs ?? DEFAULT_SESSION_MAX_AGE_MS;
    this.now = options.now ?? (() => Date.now());
  }

  private readOriginCookies(origin: string): string {
    const active = this.activeByOrigin.get(origin);
    const live = active === undefined ? "" : active.exportCookies();
    if (live !== "") {
      this.cookiesByOrigin.set(origin, live);
      return live;
    }
    return this.cookiesByOrigin.get(origin) ?? "";
  }

  private saveOriginCookies(origin: string, exportedCookies: string): void {
    const previous = this.cookiesByOrigin.get(origin) ?? "";
    if (exportedCookies === "" || exportedCookies === previous) {
      return;
    }
    this.cookiesByOrigin.set(origin, exportedCookies);
    const active = this.activeByOrigin.get(origin);
    if (active === undefined) {
      return;
    }

    this.activeByOrigin.delete(origin);
    this.trackRetire(active);
  }

  private releaseEntry(entry: ManagedSession, origin: string, exportedCookies?: string): void {
    if (exportedCookies !== undefined && exportedCookies !== "") {
      this.saveOriginCookies(origin, exportedCookies);
    }
    this.totalInFlight -= 1;
    if (entry.releaseSlot()) {
      this.retired.delete(entry);
    }
    this.stopSweepIfIdle();
    this.notifyDrain();
  }

  private trackRetire(entry: ManagedSession): void {
    if (!entry.retire()) {
      this.retired.add(entry);
    }
  }

  private retireAllActive(shouldPreserveCookies: boolean): void {
    for (const [origin, entry] of this.activeByOrigin) {
      this.recycleOrigin(origin, !shouldPreserveCookies);
      this.trackRetire(entry);
    }
    if (!shouldPreserveCookies) {
      this.cookiesByOrigin.clear();
    }
  }

  private notifyDrain(): void {
    if (this.totalInFlight > 0) {
      return;
    }
    for (const resolve of this.drainWaiters) {
      resolve();
    }
    this.drainWaiters.clear();
  }

  private async waitForDrain(signal?: AbortSignal): Promise<void> {
    if (this.totalInFlight === 0) {
      return;
    }
    if (signal?.aborted === true) {
      throw createAbortError();
    }
    await new Promise<void>((resolve, reject) => {
      const onAbort = (): void => {
        this.drainWaiters.delete(done);
        reject(createAbortError());
      };
      const done = (): void => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      };
      this.drainWaiters.add(done);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  private async ensureWsUrl(wsUrl: string, signal?: AbortSignal): Promise<void> {
    while (this.switchingWs !== null) {
      if (signal?.aborted === true) {
        throw createAbortError();
      }
      await this.switchingWs;
    }
    if (this.currentWsUrl === wsUrl) {
      return;
    }
    this.switchingWs = this.switchWsUrl(wsUrl, signal);
    try {
      await this.switchingWs;
    } finally {
      this.switchingWs = null;
    }
  }

  private async switchWsUrl(wsUrl: string, signal?: AbortSignal): Promise<void> {
    if (this.currentWsUrl !== null && this.totalInFlight > 0) {
      await this.waitForDrain(signal);
    }
    if (this.currentWsUrl === wsUrl) {
      return;
    }
    this.retireAllActive(true);
    this.runtime.set_websocket(wsUrl);
    this.currentWsUrl = wsUrl;
    this.stopSweepIfIdle();
  }

  private createRawSession(cookieJar: string): ManagedSession {
    const session = new this.runtime.HTTPSession({
      enable_cookies: true,
      ...(cookieJar !== "" && { cookie_jar: cookieJar }),
    });
    attachSafeStreamResponse(session);
    return new ManagedSession(session, this.now());
  }

  private getOrCreatePooledSession(origin: string): ManagedSession {
    const existing = this.activeByOrigin.get(origin);
    if (existing !== undefined && this.now() - existing.createdAt < this.maxAgeMs) {
      return existing;
    }
    const cookieJar = this.readOriginCookies(origin);
    if (existing !== undefined) {
      this.activeByOrigin.delete(origin);
      this.trackRetire(existing);
    }
    const entry = this.createRawSession(cookieJar);
    this.activeByOrigin.set(origin, entry);
    this.ensureSweepTimer();
    return entry;
  }

  private createOneShotSession(origin: string): ManagedSession {
    // Isolating POST on a fresh HTTPSession prevents libcurl's internal keep-alive reconnect retry.
    const entry = this.createRawSession(this.readOriginCookies(origin));
    entry.acquireSlot();
    this.retired.add(entry);
    entry.retire();
    return entry;
  }

  private sweepExpired(): void {
    const cutoff = this.now();
    for (const [origin, entry] of this.activeByOrigin) {
      if (entry.inFlight > 0 || cutoff - entry.createdAt < this.maxAgeMs) {
        continue;
      }
      this.recycleOrigin(origin, false);
    }
    this.stopSweepIfIdle();
  }

  private ensureSweepTimer(): void {
    if (this.sweepTimer !== null || this.isDisposed) {
      return;
    }
    this.sweepTimer = setInterval(
      () => {
        this.sweepExpired();
      },
      Math.min(SWEEP_INTERVAL_MS, this.maxAgeMs),
    );
  }

  private stopSweepIfIdle(): void {
    if (this.sweepTimer === null || this.activeByOrigin.size > 0 || this.retired.size > 0) {
      return;
    }
    clearInterval(this.sweepTimer);
    this.sweepTimer = null;
  }

  private recycleOrigin(origin: string, shouldClearCookies: boolean): void {
    const existing = this.activeByOrigin.get(origin);
    if (shouldClearCookies) {
      this.cookiesByOrigin.delete(origin);
    } else if (existing !== undefined) {
      const cookies = existing.exportCookies();
      if (cookies !== "") {
        this.cookiesByOrigin.set(origin, cookies);
      }
    }
    if (existing === undefined) {
      return;
    }

    this.activeByOrigin.delete(origin);
    this.trackRetire(existing);
  }

  activeCount(): number {
    return this.activeByOrigin.size;
  }

  async acquire(
    origin: string,
    wsUrl: string,
    options: AcquireOptions = {},
  ): Promise<SessionLease> {
    if (this.isDisposed) {
      throw new Error("Session jar disposed");
    }
    await this.ensureWsUrl(wsUrl, options.signal);
    if (options.signal?.aborted === true) {
      throw createAbortError();
    }
    const isOneShot = options.method === "POST";
    const entry = isOneShot
      ? this.createOneShotSession(origin)
      : this.getOrCreatePooledSession(origin);
    if (!isOneShot) {
      entry.acquireSlot();
    }
    this.totalInFlight += 1;
    let isReleased = false;
    return {
      session: entry.session,
      release: (exportedCookies?: string) => {
        if (isReleased) {
          return;
        }
        isReleased = true;
        this.releaseEntry(entry, origin, exportedCookies);
      },
    };
  }

  recycle(origin: null | string, shouldClearCookies: boolean): void {
    if (origin === null) {
      this.retireAllActive(!shouldClearCookies);
    } else {
      this.recycleOrigin(origin, shouldClearCookies);
    }
    this.stopSweepIfIdle();
  }

  dispose(): void {
    this.isDisposed = true;
    for (const entry of [...this.activeByOrigin.values(), ...this.retired]) {
      entry.forceClose();
    }
    this.activeByOrigin.clear();
    this.cookiesByOrigin.clear();
    this.retired.clear();
    this.stopSweepIfIdle();
    this.totalInFlight = 0;
    this.notifyDrain();
  }
}

export const createSessionJar = (options: SessionJarOptions): SessionJar =>
  new SessionJarManager(options);
