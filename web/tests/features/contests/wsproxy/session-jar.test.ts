import { afterEach, describe, expect, it, vi } from "vitest";

import { CurlTransferError } from "#web/features/contests/wsproxy/errors.ts";
import { createSessionJar } from "#web/features/contests/wsproxy/session-jar.ts";
import {
  attachSafeStreamResponse,
  type LibcurlHttpSession,
  type LibcurlRuntime,
} from "#web/features/contests/wsproxy/stream-guard.ts";
import { fetchCompletedResponse } from "#web/features/contests/wsproxy/worker.ts";

const createFakeRuntime = () => {
  type FakeSessionRecord = {
    readonly id: number;
    readonly options:
      | undefined
      | { readonly enable_cookies?: boolean; readonly cookie_jar?: string };
    readonly session: LibcurlHttpSession;
    cookies: string;
    closedCount: number;
  };
  const sessions: FakeSessionRecord[] = [];
  const websocketCalls: string[] = [];

  class FakeHttpSession implements LibcurlHttpSession {
    private readonly record: FakeSessionRecord;
    fetch = vi.fn<LibcurlHttpSession["fetch"]>();

    constructor(options?: {
      readonly enable_cookies?: boolean;
      readonly cookie_jar?: string;
    }) {
      const record: FakeSessionRecord = {
        id: sessions.length + 1,
        options,
        session: this,
        cookies: options?.cookie_jar ?? "",
        closedCount: 0,
      };
      this.record = record;
      sessions.push(record);
    }

    export_cookies(): string {
      return this.record.cookies;
    }

    close(): void {
      this.record.closedCount += 1;
    }
  }

  const runtime: LibcurlRuntime = {
    transport: "wsproxy",
    stdout: vi.fn(),
    stderr: vi.fn(),
    logger: vi.fn(),
    load_wasm: vi.fn(),
    set_websocket: (url: string) => {
      websocketCalls.push(url);
    },
    HTTPSession: FakeHttpSession,
  };

  return { runtime, sessions, websocketCalls };
};

afterEach(() => {
  vi.useRealTimers();
});

describe("session-jar lifecycle", () => {
  it("isolates sessions per origin and reuses warm sessions within max age", async () => {
    const fake = createFakeRuntime();
    let clock = 1000;
    const jar = createSessionJar({
      runtime: fake.runtime,
      sessionMaxAgeMs: 75_000,
      now: () => clock,
    });
    try {
      const firstA = await jar.acquire("https://a.example", "wss://relay.test/v1/ejudge/ws/");
      const firstB = await jar.acquire("https://b.example", "wss://relay.test/v1/ejudge/ws/");
      expect(firstA.session).not.toBe(firstB.session);
      expect(fake.sessions).toHaveLength(2);
      expect(fake.websocketCalls).toEqual(["wss://relay.test/v1/ejudge/ws/"]);

      firstA.release();
      clock += 30_000;
      const secondA = await jar.acquire("https://a.example", "wss://relay.test/v1/ejudge/ws/");
      expect(secondA.session).toBe(firstA.session);
      expect(fake.sessions).toHaveLength(2);

      secondA.release();
      firstB.release();
    } finally {
      jar.dispose();
    }
  });

  it("proactively recycles aged sessions, migrates cookies, and closes only after in-flight drain", async () => {
    const fake = createFakeRuntime();
    let clock = 1000;
    const jar = createSessionJar({
      runtime: fake.runtime,
      sessionMaxAgeMs: 75_000,
      now: () => clock,
    });
    try {
      const lease1 = await jar.acquire(
        "https://contest.solutions",
        "wss://relay.test/v1/ejudge/ws/",
      );
      clock += 76_000;
      const waiting = jar.acquire("https://contest.solutions", "wss://relay.test/v1/ejudge/ws/");
      expect(fake.sessions[0]?.closedCount).toBe(0);
      expect(fake.sessions).toHaveLength(1);
      lease1.release(
        "# Netscape HTTP Cookie File\ncontest.solutions\tFALSE\t/\tTRUE\t0\tEJSID\tabc",
      );
      const lease2 = await waiting;
      expect(lease2.session).not.toBe(lease1.session);
      expect(fake.sessions).toHaveLength(2);
      expect(fake.sessions[1]?.options?.cookie_jar).toContain("EJSID\tabc");
      expect(fake.sessions[0]?.closedCount).toBe(1);
      expect(fake.sessions[1]?.closedCount).toBe(0);

      lease2.release();
    } finally {
      jar.dispose();
    }
  });

  it("sweeps idle expired sessions automatically before the relay ceiling", async () => {
    vi.useFakeTimers();
    const fake = createFakeRuntime();
    let clock = 1000;
    const jar = createSessionJar({
      runtime: fake.runtime,
      sessionMaxAgeMs: 10_000,
      now: () => clock,
    });
    try {
      const lease = await jar.acquire(
        "https://contest.solutions",
        "wss://relay.test/v1/ejudge/ws/",
      );
      lease.release();
      expect(jar.activeCount()).toBe(1);

      clock += 11_000;
      vi.advanceTimersByTime(10_000);
      expect(jar.activeCount()).toBe(0);
      expect(fake.sessions[0]?.closedCount).toBe(1);
    } finally {
      jar.dispose();
    }
  });

  it("drains active requests before switching global wsUrl and supports abort while waiting", async () => {
    const fake = createFakeRuntime();
    const jar = createSessionJar({
      runtime: fake.runtime,
      sessionMaxAgeMs: 75_000,
    });
    try {
      const lease1 = await jar.acquire("https://contest.solutions", "wss://relay-1.test/ws/");
      const abortedController = new AbortController();
      const waitingAbort = jar.acquire("https://contest.solutions", "wss://relay-2.test/ws/", {
        signal: abortedController.signal,
      });
      abortedController.abort();
      await expect(waitingAbort).rejects.toMatchObject({ name: "AbortError" });
      expect(fake.websocketCalls).toEqual(["wss://relay-1.test/ws/"]);

      const switchingPromise = jar.acquire("https://contest.solutions", "wss://relay-2.test/ws/");
      await Promise.resolve();
      expect(fake.websocketCalls).toEqual(["wss://relay-1.test/ws/"]);

      lease1.release();
      const lease2 = await switchingPromise;
      expect(fake.websocketCalls).toEqual(["wss://relay-1.test/ws/", "wss://relay-2.test/ws/"]);
      expect(fake.sessions[0]?.closedCount).toBe(1);
      lease2.release();
    } finally {
      jar.dispose();
    }
  });

  it("reserves each route before waking the next waiter and aborts waiters independently", async () => {
    const fake = createFakeRuntime();
    const jar = createSessionJar({ runtime: fake.runtime });
    const origin = "https://ejudge.test";
    const routeA = "wss://a.test/ws/";
    const routeB = "wss://b.test/ws/";
    const routeC = "wss://c.test/ws/";
    try {
      const first = await jar.acquire(origin, routeA);
      const controller = new AbortController();
      const aborted = jar.acquire(origin, routeB, {
        signal: controller.signal,
      });
      const second = jar.acquire(origin, routeB);
      await Promise.resolve();
      const third = jar.acquire(origin, routeC);
      controller.abort();
      await expect(aborted).rejects.toMatchObject({ name: "AbortError" });
      first.release();
      const secondLease = await second;
      expect(fake.websocketCalls).toEqual([routeA, routeB]);
      secondLease.release();
      const thirdLease = await third;
      expect(fake.websocketCalls).toEqual([routeA, routeB, routeC]);
      thirdLease.release();
    } finally {
      jar.dispose();
    }
  });

  it.each([null, "https://ejudge.test"])(
    "ignores a cookie snapshot completing after clear for %s",
    async (target) => {
      const fake = createFakeRuntime();
      const jar = createSessionJar({ runtime: fake.runtime });
      try {
        const origin = "https://ejudge.test";
        const route = "wss://relay.test/ws/";
        const old = await jar.acquire(origin, route, { method: "POST" });
        jar.recycle(target, true);
        old.release("stale-cookie");
        const next = await jar.acquire(origin, route);
        expect(fake.sessions[1]?.options?.cookie_jar).toBeUndefined();
        next.release();
      } finally {
        jar.dispose();
      }
    },
  );

  it("starts the next same-origin request with the previous request's cookie snapshot", async () => {
    const fake = createFakeRuntime();
    const jar = createSessionJar({ runtime: fake.runtime });
    try {
      const origin = "https://ejudge.test";
      const route = "wss://relay.test/ws/";
      const first = await jar.acquire(origin, route, { method: "POST" });
      const next = jar.acquire(origin, route, { method: "POST" });
      const independent = await jar.acquire("https://other.test", route);
      independent.release();
      expect(fake.sessions).toHaveLength(2);
      first.release("first-cookie");
      const nextLease = await next;
      expect(fake.sessions[2]?.options?.cookie_jar).toBe("first-cookie");
      nextLease.release("first-and-second-cookies");
      const last = await jar.acquire(origin, route);
      expect(fake.sessions[3]?.options?.cookie_jar).toBe("first-and-second-cookies");
      last.release();
    } finally {
      jar.dispose();
    }
  });

  it.each(["GET", "POST"] as const)(
    "keeps cookie deletion from a %s whose body fails before cleanup",
    async (method) => {
      const fake = createFakeRuntime();
      const jar = createSessionJar({ runtime: fake.runtime });
      const origin = "https://ejudge.test";
      const route = "wss://relay.test/ws/";
      try {
        const seeded = await jar.acquire(origin, route);
        const oldCookies = "synthetic-cookie";
        seeded.release(oldCookies);

        const lease = await jar.acquire(origin, route, { method });
        const exportCookies = vi.spyOn(lease.session, "export_cookies").mockReturnValue(oldCookies);
        const reading = Promise.withResolvers<undefined>();
        const body = Promise.withResolvers<ArrayBuffer>();
        vi.spyOn(lease.session, "fetch").mockResolvedValue({
          status: 200,
          headers: new Headers({ "Set-Cookie": "example=; Max-Age=0" }),
          arrayBuffer: () => {
            reading.resolve(undefined);
            return body.promise;
          },
        });
        const result = fetchCompletedResponse(
          lease,
          {
            type: "send",
            id: 1,
            method,
            url: origin,
            wsUrl: route,
            headers: [],
            body: null,
            timeoutMs: null,
          },
          new AbortController().signal,
        );
        await reading.promise;
        const queuedPost = jar.acquire(origin, route, { method: "POST" });
        const failure = new CurlTransferError(18);
        body.reject(failure);
        queueMicrotask(() => {
          exportCookies.mockReturnValue("");
        });
        await expect(result).rejects.toBe(failure);
        const post = await queuedPost;
        expect(post.session.export_cookies()).toBe("");
        post.release();

        jar.recycle(origin, false);
        const afterRecycle = await jar.acquire(origin, route);
        expect(afterRecycle.session.export_cookies()).toBe("");
        afterRecycle.release();
      } finally {
        jar.dispose();
      }
    },
  );

  it("supports explicit recycle with or without clearing cookies and idempotent dispose", async () => {
    const fake = createFakeRuntime();
    const jar = createSessionJar({
      runtime: fake.runtime,
      sessionMaxAgeMs: 75_000,
    });
    const lease = await jar.acquire("https://contest.solutions", "wss://relay.test/ws/");
    lease.release("cookie-data");

    jar.recycle("https://contest.solutions", false);
    expect(fake.sessions[0]?.closedCount).toBe(1);
    const afterPreserve = await jar.acquire("https://contest.solutions", "wss://relay.test/ws/");
    expect(fake.sessions[1]?.options?.cookie_jar).toBe("cookie-data");
    afterPreserve.release();

    jar.recycle("https://contest.solutions", true);
    expect(fake.sessions[1]?.closedCount).toBe(1);
    expect(jar.activeCount()).toBe(0);

    const afterClear = await jar.acquire("https://contest.solutions", "wss://relay.test/ws/");
    expect(fake.sessions[2]?.options?.cookie_jar).toBeUndefined();
    afterClear.release();

    jar.dispose();
    jar.dispose();
    expect(fake.sessions[2]?.closedCount).toBe(1);
    await expect(jar.acquire("https://contest.solutions", "wss://relay.test/ws/")).rejects.toThrow(
      "Session jar disposed",
    );
  });

  it("isolates POST on one-shot sessions and propagates exported cookies to subsequent GETs", async () => {
    const fake = createFakeRuntime();
    const jar = createSessionJar({
      runtime: fake.runtime,
      sessionMaxAgeMs: 75_000,
    });
    try {
      const pooledLease = await jar.acquire("https://contest.solutions", "wss://relay.test/ws/");
      pooledLease.release();

      const postLease = await jar.acquire("https://contest.solutions", "wss://relay.test/ws/", {
        method: "POST",
      });
      expect(postLease.session).not.toBe(pooledLease.session);
      postLease.release("post-cookie-data");
      expect(fake.sessions[1]?.closedCount).toBe(1);

      const afterPost = await jar.acquire("https://contest.solutions", "wss://relay.test/ws/");
      expect(fake.sessions[2]?.options?.cookie_jar).toBe("post-cookie-data");
      afterPost.release();
    } finally {
      jar.dispose();
    }
  });
});

describe("attachSafeStreamResponse", () => {
  it("errors the ReadableStream when libcurl fails mid-body after headers arrived", async () => {
    let pushData: ((chunk: Uint8Array) => void) | undefined;
    let finishTransfer: ((code: number) => void) | undefined;
    const session: LibcurlHttpSession = {
      fetch: vi.fn(),
      export_cookies: () => "",
      close: vi.fn(),
      create_request: (_url, onData, onEnd) => {
        pushData = onData;
        finishTransfer = onEnd;
        return 1;
      },
    };
    attachSafeStreamResponse(session);

    let receivedStream: ReadableStream<Uint8Array> | undefined;
    const endSpy = vi.fn();
    session.stream_response?.(
      "https://contest.solutions/cgi-bin/new-client",
      (stream) => {
        receivedStream = stream;
      },
      endSpy,
    );

    pushData?.(new TextEncoder().encode("partial-body"));
    expect(receivedStream).toBeDefined();
    const reader = receivedStream?.getReader();
    const first = await reader?.read();
    expect(new TextDecoder().decode(first?.value)).toBe("partial-body");
    finishTransfer?.(18);
    expect(endSpy).toHaveBeenCalledWith(18);
    await expect(reader?.read()).rejects.toBeInstanceOf(CurlTransferError);
  });

  it("propagates AbortError when abortSignal fires mid-body", async () => {
    let pushData: ((chunk: Uint8Array) => void) | undefined;
    const session: LibcurlHttpSession = {
      fetch: vi.fn(),
      export_cookies: () => "",
      close: vi.fn(),
      create_request: (_url, onData) => {
        pushData = onData;
        return 1;
      },
    };
    attachSafeStreamResponse(session);

    let receivedStream: ReadableStream<Uint8Array> | undefined;
    const controller = new AbortController();
    const endSpy = vi.fn();
    session.stream_response?.(
      "https://contest.solutions/cgi-bin/new-client",
      (stream) => {
        receivedStream = stream;
      },
      endSpy,
      controller.signal,
    );

    pushData?.(new TextEncoder().encode("chunk-1"));
    const reader = receivedStream?.getReader();
    const first = await reader?.read();
    expect(new TextDecoder().decode(first?.value)).toBe("chunk-1");
    controller.abort();
    expect(endSpy).toHaveBeenCalledWith(-1);
    await expect(reader?.read()).rejects.toMatchObject({ name: "AbortError" });
  });
});

it("pools only declared reads and rotates the pool when a one-shot POST changes cookies", async () => {
  const fake = createFakeRuntime();
  const jar = createSessionJar({ runtime: fake.runtime });
  const read = () =>
    jar.acquire("https://ejudge.test", "wss://relay.test/ws/", {
      method: "POST",
      isReadOnly: true,
    });
  const write = () =>
    jar.acquire("https://ejudge.test", "wss://relay.test/ws/", {
      method: "POST",
    });
  try {
    const first = await read();
    first.release("old");
    const second = await read();
    expect(second.session).toBe(first.session);
    second.release();
    const isolated = await write();
    expect(isolated.session).not.toBe(first.session);
    expect(fake.sessions[1]?.options?.cookie_jar).toBe("old");
    isolated.release("new");
    const third = await read();
    expect(third.session).not.toBe(first.session);
    expect(fake.sessions[2]?.options?.cookie_jar).toBe("new");
    third.release();
    const next = await write();
    expect(next.session).not.toBe(isolated.session);
    next.release();
  } finally {
    jar.dispose();
  }
});

const trackPromise = async <T>(promise: Promise<T>, onDone: () => void): Promise<T> => {
  const value = await promise;
  onDone();
  return value;
};

it("runs up to two concurrent isReadOnly leases per origin and queues third read and writes", async () => {
  const fake = createFakeRuntime();
  const jar = createSessionJar({ runtime: fake.runtime });
  const acquireRead = () =>
    jar.acquire("https://concurrent.test", "wss://relay.test/ws/", {
      method: "POST",
      isReadOnly: true,
    });
  const acquireWrite = () =>
    jar.acquire("https://concurrent.test", "wss://relay.test/ws/", {
      method: "POST",
    });
  try {
    const r1 = await acquireRead();
    const r2 = await acquireRead();
    expect(r1.session).not.toBe(r2.session);
    expect(fake.sessions).toHaveLength(2);

    let isThirdResolved = false;
    const r3Promise = trackPromise(acquireRead(), () => {
      isThirdResolved = true;
    });
    let isWriteResolved = false;
    const writePromise = trackPromise(acquireWrite(), () => {
      isWriteResolved = true;
    });
    await Promise.resolve();
    expect(isThirdResolved).toBe(false);
    expect(isWriteResolved).toBe(false);

    r1.release();
    const r3 = await r3Promise;
    expect(r3.session).toBe(r1.session);
    expect(isWriteResolved).toBe(false);

    r2.release();
    await Promise.resolve();
    expect(isWriteResolved).toBe(false);

    r3.release();
    const w1 = await writePromise;
    expect(isWriteResolved).toBe(true);
    w1.release();
  } finally {
    jar.dispose();
  }
});
