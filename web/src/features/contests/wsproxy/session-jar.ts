import { createAbortError } from "./contract.ts";
import {
  type AcquireOptions,
  canAcquireFlight,
  countTotalInFlight,
  finishFlightState,
  type LeaseMeta,
  type OriginFlightState,
  partitionExpiredSessions,
  retirePoolEntries,
  type SessionJar,
  type SessionJarOptions,
  type SessionLease,
  waitForReleaseSignal,
} from "./session-pool.ts";
import { attachSafeStreamResponse, type LibcurlRuntime, ManagedSession } from "./stream-guard.ts";

export type { SessionJar, SessionJarOptions, SessionLease } from "./session-pool.ts";

// Keep sessions below the 90s server relay lifetime so pooled sockets rotate proactively.
export const DEFAULT_SESSION_MAX_AGE_MS = 75_000;
export const DEFAULT_READ_ONLY_CONCURRENCY = 2;
const SWEEP_INTERVAL_MS = 15_000;

const requiresSeparateSession = (options: AcquireOptions) =>
  options.method === "POST" && options.isReadOnly !== true;

const isConcurrentRead = (options: AcquireOptions): boolean =>
  options.isReadOnly === true || (options.method === "GET" && options.isReadOnly !== false);

class SessionJarManager implements SessionJar {
  private readonly runtime: LibcurlRuntime;
  private readonly maxAgeMs: number;
  private readonly maxReadOnlyConcurrency: number;
  private readonly now: () => number;
  private readonly poolsByOrigin = new Map<string, ManagedSession[]>();
  private readonly cookiesByOrigin = new Map<string, string>();
  private readonly retired = new Set<ManagedSession>();
  private readonly inFlightByOrigin = new Map<string, OriginFlightState>();
  private readonly waiters = new Set<() => void>();
  private currentWsUrl: null | string = null;
  private sweepTimer: null | ReturnType<typeof setInterval> = null;
  private isDisposed = false;

  constructor(options: SessionJarOptions) {
    this.runtime = options.runtime;
    this.maxAgeMs = options.sessionMaxAgeMs ?? DEFAULT_SESSION_MAX_AGE_MS;
    this.maxReadOnlyConcurrency = Math.max(
      1,
      options.maxReadOnlyConcurrency ?? DEFAULT_READ_ONLY_CONCURRENCY,
    );
    this.now = options.now ?? (() => Date.now());
  }

  private getOrCreateFlight(origin: string): OriginFlightState {
    const existing = this.inFlightByOrigin.get(origin);
    if (existing !== undefined) {
      return existing;
    }
    const created: OriginFlightState = {
      readers: 0,
      isExclusive: false,
      cookieEpoch: 0,
    };
    this.inFlightByOrigin.set(origin, created);
    return created;
  }

  private saveCookiesIfValid(meta: LeaseMeta, exportedCookies: string): void {
    const flight = this.inFlightByOrigin.get(meta.origin);
    if (flight?.cookieEpoch !== meta.leaseEpoch) {
      return;
    }
    const previous = this.cookiesByOrigin.get(meta.origin) ?? "";
    if (exportedCookies === "") {
      this.cookiesByOrigin.delete(meta.origin);
    } else {
      this.cookiesByOrigin.set(meta.origin, exportedCookies);
    }
    if (exportedCookies === previous) {
      return;
    }
    flight.cookieEpoch += 1;
    this.retireOtherPooled(meta.origin, meta.entry);
  }

  private releaseEntry(meta: LeaseMeta, exportedCookies?: string): void {
    if (exportedCookies !== undefined) {
      this.saveCookiesIfValid(meta, exportedCookies);
    }
    finishFlightState(this.inFlightByOrigin, meta.origin, meta.isRead);
    if (meta.entry.releaseSlot()) {
      this.retired.delete(meta.entry);
    }
    this.stopSweepIfIdle();
    this.notifyWaiters();
  }

  private retireOtherPooled(origin: string, keep: ManagedSession): void {
    const remaining = retirePoolEntries(
      this.poolsByOrigin.get(origin),
      (item) => {
        this.trackRetire(item);
      },
      keep,
    );
    if (remaining.length === 0) {
      this.poolsByOrigin.delete(origin);
    } else {
      this.poolsByOrigin.set(origin, remaining);
    }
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

  private switchWsUrl(wsUrl: string): void {
    for (const origin of this.poolsByOrigin.keys()) {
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
    const { fresh, expired } = partitionExpiredSessions(
      this.poolsByOrigin.get(origin) ?? [],
      this.now(),
      this.maxAgeMs,
    );
    for (const item of expired) {
      this.trackRetire(item);
    }
    const idle = fresh.find((entry) => entry.inFlight === 0);
    const chosen = idle ?? this.createRawSession(this.cookiesByOrigin.get(origin) ?? "");
    if (idle === undefined) {
      fresh.push(chosen);
    }
    this.poolsByOrigin.set(origin, fresh);
    this.ensureSweepTimer();
    return chosen;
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
    for (const [origin, pool] of this.poolsByOrigin) {
      const { fresh, expired } = partitionExpiredSessions(pool, cutoff, this.maxAgeMs);
      for (const entry of expired) {
        this.trackRetire(entry);
      }
      if (fresh.length === 0) {
        this.poolsByOrigin.delete(origin);
      } else {
        this.poolsByOrigin.set(origin, fresh);
      }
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
    if (this.sweepTimer === null || this.poolsByOrigin.size > 0 || this.retired.size > 0) {
      return;
    }
    clearInterval(this.sweepTimer);
    this.sweepTimer = null;
  }

  private recycleOrigin(origin: string, shouldClearCookies: boolean): void {
    if (shouldClearCookies) {
      this.cookiesByOrigin.delete(origin);
      const inFlight = this.inFlightByOrigin.get(origin);
      if (inFlight !== undefined) {
        inFlight.cookieEpoch += 1;
      }
    }
    retirePoolEntries(this.poolsByOrigin.get(origin), (entry) => {
      this.trackRetire(entry);
    });
    this.poolsByOrigin.delete(origin);
  }

  private reserveLease(origin: string, isOneShot: boolean, isRead: boolean): SessionLease {
    const entry = isOneShot
      ? this.createOneShotSession(origin)
      : this.getOrCreatePooledSession(origin);
    if (!isOneShot) {
      entry.acquireSlot();
    }
    const flight = this.getOrCreateFlight(origin);
    const meta: LeaseMeta = {
      entry,
      origin,
      isRead,
      leaseEpoch: flight.cookieEpoch,
    };
    if (isRead) {
      flight.readers += 1;
    } else {
      flight.isExclusive = true;
    }
    let isReleased = false;
    return {
      session: entry.session,
      release: (exportedCookies?: string) => {
        if (isReleased) {
          return;
        }
        isReleased = true;
        if (!this.isDisposed) {
          this.releaseEntry(meta, exportedCookies);
        }
      },
    };
  }

  activeCount(): number {
    let count = 0;
    for (const pool of this.poolsByOrigin.values()) {
      count += pool.length;
    }
    return count;
  }

  async acquire(
    origin: string,
    wsUrl: string,
    options: AcquireOptions = {},
  ): Promise<SessionLease> {
    const isRead = isConcurrentRead(options);
    for (;;) {
      if (this.isDisposed) {
        throw new Error("Session jar disposed");
      }
      if (options.signal?.aborted === true) {
        throw createAbortError();
      }
      const isSwitchBlocked =
        this.currentWsUrl !== wsUrl && countTotalInFlight(this.inFlightByOrigin) > 0;
      if (
        !isSwitchBlocked &&
        canAcquireFlight(this.inFlightByOrigin.get(origin), isRead, this.maxReadOnlyConcurrency)
      ) {
        break;
      }
      await waitForReleaseSignal(this.waiters, options.signal);
    }
    if (this.currentWsUrl !== wsUrl) {
      this.switchWsUrl(wsUrl);
    }
    return this.reserveLease(origin, requiresSeparateSession(options), isRead);
  }

  recycle(origin: null | string, shouldClearCookies: boolean): void {
    const origins =
      origin === null
        ? new Set([
            ...this.poolsByOrigin.keys(),
            ...this.cookiesByOrigin.keys(),
            ...this.inFlightByOrigin.keys(),
          ])
        : [origin];
    for (const key of origins) {
      this.recycleOrigin(key, shouldClearCookies);
    }
    this.stopSweepIfIdle();
  }

  dispose(): void {
    this.isDisposed = true;
    for (const entry of [...[...this.poolsByOrigin.values()].flat(), ...this.retired]) {
      entry.forceClose();
    }
    this.poolsByOrigin.clear();
    this.cookiesByOrigin.clear();
    this.retired.clear();
    this.stopSweepIfIdle();
    this.inFlightByOrigin.clear();
    this.notifyWaiters();
  }
}

export const createSessionJar = (options: SessionJarOptions): SessionJar =>
  new SessionJarManager(options);
