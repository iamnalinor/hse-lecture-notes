import type { LibcurlHttpSession, LibcurlRuntime, ManagedSession } from "./stream-guard.ts";

import { createAbortError } from "./contract.ts";

export type AcquireOptions = {
  readonly isReadOnly?: boolean;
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
  readonly maxReadOnlyConcurrency?: number;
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

export const waitForReleaseSignal = (
  waiters: Set<() => void>,
  signal?: AbortSignal,
): Promise<void> =>
  new Promise<void>((resolve, reject) => {
    const onAbort = (): void => {
      waiters.delete(done);
      reject(createAbortError());
    };
    const done = (): void => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    };
    waiters.add(done);
    signal?.addEventListener("abort", onAbort, { once: true });
  });

export type OriginFlightState = {
  readers: number;
  isExclusive: boolean;
  cookieEpoch: number;
};

export type LeaseMeta = {
  readonly entry: ManagedSession;
  readonly origin: string;
  readonly isRead: boolean;
  readonly leaseEpoch: number;
};

export const countTotalInFlight = (flights: ReadonlyMap<string, OriginFlightState>): number => {
  let total = 0;
  for (const state of flights.values()) {
    total += state.readers + (state.isExclusive ? 1 : 0);
  }
  return total;
};

export const canAcquireFlight = (
  state: OriginFlightState | undefined,
  isRead: boolean,
  maxReaders: number,
): boolean => {
  if (state === undefined) {
    return true;
  }
  if (state.isExclusive) {
    return false;
  }
  return isRead ? state.readers < maxReaders : state.readers === 0;
};

export const partitionExpiredSessions = (
  pool: readonly ManagedSession[],
  cutoff: number,
  maxAgeMs: number,
): { readonly fresh: ManagedSession[]; readonly expired: ManagedSession[] } => {
  const fresh: ManagedSession[] = [];
  const expired: ManagedSession[] = [];
  for (const entry of pool) {
    if (entry.inFlight === 0 && cutoff - entry.createdAt >= maxAgeMs) {
      expired.push(entry);
    } else {
      fresh.push(entry);
    }
  }
  return { fresh, expired };
};

export const createSendMarks = (id: number) => {
  const perf = typeof globalThis.performance === "object" ? globalThis.performance : undefined;
  const mark = (name: string): void => {
    if (typeof perf?.mark === "function") {
      perf.mark(name);
    }
  };
  const clearMark = (name: string): void => {
    if (typeof perf?.clearMarks === "function") {
      perf.clearMarks(name);
    }
  };
  const measure = (name: string, start: string, end: string): void => {
    if (typeof perf?.measure !== "function") {
      return;
    }
    try {
      perf.measure(name, start, end);
    } catch {
      // Ignore missing marks if cleared externally.
    }
  };
  const start = `bj:wsproxy:start:${id}`;
  const relay = `bj:wsproxy:relay:${id}`;
  const end = `bj:wsproxy:end:${id}`;
  mark(start);
  return {
    markRelay: () => {
      mark(relay);
      measure("bj:wsproxy:relay", start, relay);
      clearMark(start);
    },
    markEnd: () => {
      mark(end);
      measure("bj:wsproxy:attempt", relay, end);
      clearMark(relay);
      clearMark(end);
    },
    clear: () => {
      clearMark(start);
      clearMark(relay);
      clearMark(end);
    },
  };
};

export const retirePoolEntries = (
  pool: readonly ManagedSession[] | undefined,
  onRetire: (entry: ManagedSession) => void,
  keep?: ManagedSession,
): ManagedSession[] =>
  (pool ?? []).filter((item) => {
    if (item === keep) {
      return true;
    }
    onRetire(item);
    return false;
  });

export const finishFlightState = (
  flights: Map<string, OriginFlightState>,
  origin: string,
  isRead: boolean,
): void => {
  const state = flights.get(origin);
  if (state === undefined) {
    return;
  }
  if (isRead) {
    state.readers = Math.max(0, state.readers - 1);
  } else {
    state.isExclusive = false;
  }
  if (state.readers === 0 && !state.isExclusive) {
    flights.delete(origin);
  }
};
