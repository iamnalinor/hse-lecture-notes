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
  readonly isReadOnly?: boolean;
  readonly method?: "GET" | "POST";
  readonly signal?: AbortSignal;
};

const requiresSeparateSession = (options: AcquireOptions) =>
  options.method === "POST" && options.isReadOnly !== true;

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
  private readonly inFlightByOrigin = new Map<string, { canSaveCookies: boolean }>();
  private readonly waiters = new Set<() => void>();
  private currentWsUrl: null | string = null;
  private sweepTimer: null | ReturnType<typeof setInterval> = null;
  private isDisposed = false;

  constructor(options: SessionJarOptions) {
    this.runtime = options.runtime;
    this.maxAgeMs = options.sessionMaxAgeMs ?? DEFAULT_SESSION_MAX_AGE_MS;
    this.now = options.now ?? (() => Date.now());
  }

  private releaseEntry(entry: ManagedSession, origin: string, exportedCookies?: string): void {
    if (
      exportedCookies !== undefined &&
      this.inFlightByOrigin.get(origin)?.canSaveCookies === true
    ) {
      const previous = this.cookiesByOrigin.get(origin) ?? "";
      if (exportedCookies === "") {
        this.cookiesByOrigin.delete(origin);
      } else {
        this.cookiesByOrigin.set(origin, exportedCookies);
      }
      const active = this.activeByOrigin.get(origin);
      if (active !== undefined && active !== entry && exportedCookies !== previous) {
        this.recycleOrigin(origin, false);
      }
    }
    this.inFlightByOrigin.delete(origin);
    if (entry.releaseSlot()) {
      this.retired.delete(entry);
    }
    this.stopSweepIfIdle();
    this.notifyWaiters();
  }

  private trackRetire(entry: ManagedSession): void {
    if (!entry.retire()) {
      this.retired.add(entry);
    }
  }

  private notifyWaiters(): void {
    for (const resolve of this.waiters) {
      resolve();
    }
    this.waiters.clear();
  }

  private waitForRelease(signal?: AbortSignal): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const onAbort = (): void => {
        this.waiters.delete(done);
        reject(createAbortError());
      };
      const done = (): void => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      };
      this.waiters.add(done);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  private switchWsUrl(wsUrl: string): void {
    for (const origin of this.activeByOrigin.keys()) {
      this.recycleOrigin(origin, false);
    }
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
    const cookieJar = this.cookiesByOrigin.get(origin) ?? "";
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
    // Isolating writes and unknown POSTs on a fresh HTTPSession prevents libcurl's internal keep-alive reconnect retry.
    const entry = this.createRawSession(this.cookiesByOrigin.get(origin) ?? "");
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
      const inFlight = this.inFlightByOrigin.get(origin);
      if (inFlight !== undefined) {
        inFlight.canSaveCookies = false;
      }
    }
    if (existing === undefined) {
      return;
    }

    this.activeByOrigin.delete(origin);
    this.trackRetire(existing);
  }

  private reserveLease(origin: string, isOneShot: boolean): SessionLease {
    const entry = isOneShot
      ? this.createOneShotSession(origin)
      : this.getOrCreatePooledSession(origin);
    if (!isOneShot) {
      entry.acquireSlot();
    }
    this.inFlightByOrigin.set(origin, { canSaveCookies: true });
    let isReleased = false;
    return {
      session: entry.session,
      release: (exportedCookies?: string) => {
        if (isReleased) {
          return;
        }
        isReleased = true;
        if (!this.isDisposed) {
          this.releaseEntry(entry, origin, exportedCookies);
        }
      },
    };
  }

  activeCount(): number {
    return this.activeByOrigin.size;
  }

  async acquire(
    origin: string,
    wsUrl: string,
    options: AcquireOptions = {},
  ): Promise<SessionLease> {
    for (;;) {
      if (this.isDisposed) {
        throw new Error("Session jar disposed");
      }
      if (options.signal?.aborted === true) {
        throw createAbortError();
      }
      const isSwitchBlocked = this.currentWsUrl !== wsUrl && this.inFlightByOrigin.size > 0;
      // Concurrent handles for an origin load and write full cookie snapshots.
      if (!isSwitchBlocked && !this.inFlightByOrigin.has(origin)) {
        break;
      }
      await this.waitForRelease(options.signal);
    }
    // Changing the global route and reserving the lease must run in the same turn.
    if (this.currentWsUrl !== wsUrl) {
      this.switchWsUrl(wsUrl);
    }
    return this.reserveLease(origin, requiresSeparateSession(options));
  }

  recycle(origin: null | string, shouldClearCookies: boolean): void {
    if (origin === null) {
      for (const key of this.activeByOrigin.keys()) {
        this.recycleOrigin(key, shouldClearCookies);
      }
      if (shouldClearCookies) {
        this.cookiesByOrigin.clear();
        for (const inFlight of this.inFlightByOrigin.values()) {
          inFlight.canSaveCookies = false;
        }
      }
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
    this.inFlightByOrigin.clear();
    this.notifyWaiters();
  }
}

export const createSessionJar = (options: SessionJarOptions): SessionJar =>
  new SessionJarManager(options);
