import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  MainToWorkerMessage,
  SendWorkerMessage,
  WorkerToMainMessage,
} from "#web/features/contests/wsproxy/protocol.ts";

import { readStoredAuth } from "#web/api/chat/storage.ts";
import { requestTurnstileToken } from "#web/api/chat/widgets.ts";
import {
  createHseRelayUrlResolver,
  relayBaseUrlFromApi,
} from "#web/features/contests/wsproxy/allowance.ts";
import { isProviderError } from "#web/features/contests/wsproxy/contract.ts";
import {
  createHseWsproxyTransport,
  createWsproxyTransport,
} from "#web/features/contests/wsproxy/transport.ts";

import { seedChatAuth } from "../../../support/chat-auth.ts";

vi.mock("#web/api/chat/widgets.ts", () => ({
  getBrowserFingerprint: vi.fn().mockResolvedValue("fingerprint"),
  requestTurnstileToken: vi.fn().mockResolvedValue("turnstile"),
  subscribeTurnstileCancellation: vi.fn(() => vi.fn()),
}));

class FakeWorker extends EventTarget {
  readonly sent: MainToWorkerMessage[] = [];
  terminated = false;

  /** Transfers like a real Worker: the sender's transferred buffers become detached. */
  postMessage(message: MainToWorkerMessage, transfer?: Transferable[]): void {
    this.sent.push(transfer === undefined ? message : structuredClone(message, { transfer }));
  }

  terminate(): void {
    this.terminated = true;
  }

  emitMessage(data: WorkerToMainMessage): void {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }

  emitError(): void {
    this.dispatchEvent(new Event("error"));
  }
}

const textBuffer = (text: string): ArrayBuffer => {
  const bytes = new TextEncoder().encode(text);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
};

const createReadyWorkerFactory = (workers: FakeWorker[]) => (): Worker => {
  const worker = new FakeWorker();
  workers.push(worker);
  queueMicrotask(() => {
    worker.emitMessage({ type: "ready" });
  });
  return worker as unknown as Worker;
};

const sentRequests = (worker: FakeWorker | undefined): SendWorkerMessage[] =>
  (worker?.sent ?? []).filter((msg): msg is SendWorkerMessage => msg.type === "send");

const captureRejection = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return error;
  }
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  globalThis.localStorage.clear();
});

describe("createWsproxyTransport", () => {
  it("lazily spawns a worker, serializes form POST, sanitizes response URL, and preserves exact headers", async () => {
    const workers: FakeWorker[] = [];
    const transport = createWsproxyTransport({
      wsUrl: "wss://hse-api.nalinor.dev/v1/ejudge/ws",
      assetsBaseUrl: "/bj/curl/",
      createWorker: createReadyWorkerFactory(workers),
    });

    expect(transport.kind).toBe("wsproxy");
    expect(workers).toHaveLength(0);

    const form = new URLSearchParams({ action: "contest-status-json", json: "1", SID: "s1" });
    const pending = transport.send({
      method: "POST",
      url: "https://contest.solutions/cgi-bin/new-client",
      headers: { Cookie: "EJSID=e1" },
      body: form,
      isReadOnly: true,
    });

    await vi.waitFor(() => {
      expect(sentRequests(workers[0])).toHaveLength(1);
    });
    const sendMsg = sentRequests(workers[0])[0];
    expect(sendMsg?.wsUrl).toBe("wss://hse-api.nalinor.dev/v1/ejudge/ws/");
    expect(sendMsg?.isReadOnly).toBe(true);
    expect(sendMsg?.headers).toContainEqual(["Cookie", "EJSID=e1"]);
    expect(sendMsg?.headers).toContainEqual([
      "Content-Type",
      "application/x-www-form-urlencoded;charset=UTF-8",
    ]);
    expect(new TextDecoder().decode(sendMsg?.body ?? new ArrayBuffer(0))).toBe(form.toString());

    workers[0]?.emitMessage({
      type: "response",
      id: sendMsg?.id ?? 1,
      status: 200,
      url: "https://contest.solutions/cgi-bin/new-client?SID=s1&EJSID=e1",
      headers: [["Content-Type", "text/html"]],
      body: textBuffer("<p>raw</p>"),
    });

    const response = await pending;
    expect(response.status).toBe(200);
    expect(response.url).toBe("https://contest.solutions/cgi-bin/new-client");
    expect(response.headers.get("content-type")).toBe("text/html");
    expect(await response.text()).toBe("<p>raw</p>");
    expect(new TextDecoder().decode(await response.bytes())).toBe("<p>raw</p>");
    transport.dispose();
  });

  it("serializes FormData multipart uploads with filenames and boundaries", async () => {
    const workers: FakeWorker[] = [];
    const transport = createWsproxyTransport({
      wsUrl: "wss://hse-api.nalinor.dev/v1/ejudge/ws/",
      assetsBaseUrl: "/bj/curl/",
      createWorker: createReadyWorkerFactory(workers),
    });

    const multipart = new FormData();
    multipart.set("action", "submit-run");
    multipart.set("file", new Blob(["int main() {}\n"], { type: "text/plain" }), "main.c");
    const pendingMultipart = transport.send({
      method: "POST",
      url: "https://contest.solutions/cgi-bin/new-client",
      body: multipart,
    });
    await vi.waitFor(() => {
      expect(sentRequests(workers[0])).toHaveLength(1);
    });
    const multiMsg = sentRequests(workers[0])[0];
    const contentType = multiMsg?.headers.find(([k]) => k.toLowerCase() === "content-type")?.[1];
    expect(contentType).toMatch(/^multipart\/form-data; boundary=/u);
    expect(new TextDecoder().decode(multiMsg?.body ?? new ArrayBuffer(0))).toContain(
      "int main() {}",
    );
    workers[0]?.emitMessage({
      type: "response",
      id: multiMsg?.id ?? 1,
      status: 200,
      url: "https://contest.solutions/cgi-bin/new-client",
      headers: [["Content-Type", "application/json"]],
      body: textBuffer('{"ok":true}'),
    });

    expect(await (await pendingMultipart).text()).toBe('{"ok":true}');
    transport.dispose();
  });

  it("cancels in-flight requests on AbortSignal and enforces timeoutMs including body reads", async () => {
    const workers: FakeWorker[] = [];
    const transport = createWsproxyTransport({
      wsUrl: "wss://hse-api.nalinor.dev/v1/ejudge/ws/",
      assetsBaseUrl: "/bj/curl/",
      createWorker: createReadyWorkerFactory(workers),
    });

    const preAborted = new AbortController();
    preAborted.abort();
    await expect(
      transport.send({ method: "GET", url: "https://contest.solutions/" }, preAborted.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(workers).toHaveLength(0);

    const abortController = new AbortController();
    const abortedCall = transport.send(
      { method: "GET", url: "https://contest.solutions/" },
      abortController.signal,
    );
    await vi.waitFor(() => {
      expect(sentRequests(workers[0])).toHaveLength(1);
    });
    abortController.abort();
    await expect(abortedCall).rejects.toMatchObject({ name: "AbortError" });
    expect(workers[0]?.sent.some((msg) => msg.type === "cancel" && msg.reason === "abort")).toBe(
      true,
    );

    vi.useFakeTimers();
    const settled = captureRejection(
      transport.send({
        method: "POST",
        url: "https://contest.solutions/cgi-bin/new-client",
        body: new URLSearchParams({ action: "submit-run" }),
        timeoutMs: 120,
      }),
    );
    await vi.advanceTimersByTimeAsync(150);
    const timeoutError = await settled;
    expect(isProviderError(timeoutError)).toBe(true);
    expect(timeoutError).toMatchObject({ kind: "timeout" });
    expect(sentRequests(workers[0])).toHaveLength(2);
    expect(workers[0]?.sent.some((msg) => msg.type === "cancel" && msg.reason === "timeout")).toBe(
      true,
    );

    vi.useRealTimers();
    vi.unstubAllEnvs();
    const readAbort = new AbortController();
    const readCall = transport.send(
      { method: "GET", url: "https://contest.solutions/" },
      readAbort.signal,
    );
    await vi.waitFor(() => {
      expect(sentRequests(workers[0])).toHaveLength(3);
    });
    const thirdSend = sentRequests(workers[0])[2];
    workers[0]?.emitMessage({
      type: "response",
      id: thirdSend?.id ?? 3,
      status: 200,
      url: "https://contest.solutions/",
      headers: [],
      body: textBuffer("ok"),
    });
    const res = await readCall;
    readAbort.abort();
    await expect(res.text()).rejects.toMatchObject({ name: "AbortError" });
    await expect(res.bytes()).rejects.toMatchObject({ name: "AbortError" });
    transport.dispose();
  });

  it("recovers from worker crash, forwards explicit recycle, and rejects sends after dispose", async () => {
    const workers: FakeWorker[] = [];
    const transport = createWsproxyTransport({
      wsUrl: "wss://hse-api.nalinor.dev/v1/ejudge/ws/",
      assetsBaseUrl: "/bj/curl/",
      createWorker: createReadyWorkerFactory(workers),
    });

    const crashedCall = transport.send({
      method: "POST",
      url: "https://contest.solutions/cgi-bin/new-client",
      body: new URLSearchParams({ action: "submit-run" }),
    });
    await vi.waitFor(() => {
      expect(sentRequests(workers[0])).toHaveLength(1);
    });
    workers[0]?.emitError();
    await expect(crashedCall).rejects.toMatchObject({ kind: "offline", retryable: true });
    expect(workers[0]?.terminated).toBe(true);

    const nextCall = transport.send({ method: "GET", url: "https://contest.solutions/" });
    await vi.waitFor(() => {
      expect(sentRequests(workers[1])).toHaveLength(1);
    });
    const nextSend = sentRequests(workers[1])[0];
    workers[1]?.emitMessage({
      type: "response",
      id: nextSend?.id ?? 2,
      status: 200,
      url: "https://contest.solutions/",
      headers: [],
      body: textBuffer("recovered"),
    });
    expect(await (await nextCall).text()).toBe("recovered");
    transport.dispose();
  });

  it("cancels a POST waiting for the relay URL when disposed", async () => {
    const workers: FakeWorker[] = [];
    const relay = Promise.withResolvers<string>();
    const resolver = vi.fn((_signal?: AbortSignal) => relay.promise);
    const transport = createWsproxyTransport({
      wsUrl: resolver,
      assetsBaseUrl: "/bj/curl/",
      createWorker: createReadyWorkerFactory(workers),
    });
    const result = captureRejection(
      transport.send({
        method: "POST",
        url: "https://ejudge.test/submit",
        body: new URLSearchParams({ answer: "example" }),
      }),
    );
    transport.dispose();
    relay.resolve("wss://relay.test/ws/");
    expect(resolver.mock.calls[0]?.[0]?.aborted).toBe(true);
    await expect(result).resolves.toMatchObject({ kind: "offline", retryable: false });
    expect(workers).toHaveLength(0);
  });

  it("settles a recycle disposed before it can post to the ready worker", async () => {
    const workers: FakeWorker[] = [];
    const transport = createWsproxyTransport({
      wsUrl: "wss://relay.test/ws/",
      assetsBaseUrl: "/bj/curl/",
      createWorker: createReadyWorkerFactory(workers),
    });
    const first = captureRejection(transport.send({ method: "GET", url: "https://ejudge.test/" }));
    await vi.waitFor(() => {
      expect(sentRequests(workers[0])).toHaveLength(1);
    });
    const recycling = captureRejection(transport.recycle());
    transport.dispose();
    await first;
    expect(workers[0]?.sent.some((message) => message.type === "recycle")).toBe(false);
    await expect(recycling).resolves.toMatchObject({ kind: "offline", retryable: false });
  });

  it("forwards explicit recycle and rejects sends after dispose", async () => {
    const workers: FakeWorker[] = [];
    const transport = createWsproxyTransport({
      wsUrl: "wss://hse-api.nalinor.dev/v1/ejudge/ws/",
      assetsBaseUrl: "/bj/curl/",
      createWorker: createReadyWorkerFactory(workers),
    });

    const firstCall = transport.send({ method: "GET", url: "https://contest.solutions/" });
    await vi.waitFor(() => {
      expect(sentRequests(workers[0])).toHaveLength(1);
    });
    workers[0]?.emitMessage({
      type: "response",
      id: sentRequests(workers[0])[0]?.id ?? 1,
      status: 200,
      url: "https://contest.solutions/",
      headers: [],
      body: textBuffer("ok"),
    });
    await firstCall;

    const recyclePromise = transport.recycle({
      origin: "https://contest.solutions",
      clearCookies: true,
    });
    await vi.waitFor(() => {
      expect(workers[0]?.sent.some((msg) => msg.type === "recycle")).toBe(true);
    });
    const recycleMsg = workers[0]?.sent.find((msg) => msg.type === "recycle");
    expect(recycleMsg).toMatchObject({
      type: "recycle",
      origin: "https://contest.solutions",
      clearCookies: true,
    });
    workers[0]?.emitMessage({
      type: "recycled",
      id: recycleMsg?.type === "recycle" ? recycleMsg.id : 2,
    });
    await recyclePromise;

    transport.dispose();
    expect(workers[0]?.terminated).toBe(true);
    await expect(
      transport.send({ method: "GET", url: "https://contest.solutions/" }),
    ).rejects.toMatchObject({ kind: "offline", retryable: false });
  });
});

describe("HSE allowance relay integration", () => {
  it("builds clean relay URLs without embedding tokens", () => {
    expect(relayBaseUrlFromApi("https://hse-api.nalinor.dev")).toBe(
      "wss://hse-api.nalinor.dev/v1/ejudge/ws/",
    );
    expect(relayBaseUrlFromApi("http://127.0.0.1:8787/")).toBe("ws://127.0.0.1:8787/v1/ejudge/ws/");
    expect(() => relayBaseUrlFromApi("")).toThrow();
  });

  it.each([
    [401, "offline"],
    [403, "forbidden"],
    [429, "rateLimited"],
    [503, "offline"],
  ] as const)("preserves the allowance HTTP %i without exposing its body", async (status, kind) => {
    vi.stubEnv("VITE_CHAT_API_URL", "https://api.test");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json({ message: "fixture-private-body" }, { status }));
    const transport = createHseWsproxyTransport({
      hooks: { getContainer: () => null, onInteractiveClose: vi.fn(), onInteractiveOpen: vi.fn() },
      assetsBaseUrl: "/bj/curl/",
    });
    try {
      await expect(
        transport.send({ method: "GET", url: "https://contest.solutions/" }),
      ).rejects.toMatchObject({
        kind,
        httpStatus: status,
        message: `${kind} (POST /v1/allowance · HTTP ${String(status)})`,
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      transport.dispose();
    }
  });

  it("reuses cached allowance from existing chat storage with zero extra network calls", async () => {
    vi.stubEnv("VITE_CHAT_API_URL", "https://hse-api.nalinor.dev");
    globalThis.localStorage.setItem(
      "hse_chat_auth",
      JSON.stringify({
        browserToken: "bt-1",
        sessionToken: null,
        tier: "guest",
        user: null,
        allowanceToken: "allow-jwt-secret",
        allowanceExpiresAt: Date.now() + 10 * 60_000,
      }),
    );
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const hooks = {
      getContainer: () => null,
      onInteractiveClose: vi.fn(),
      onInteractiveOpen: vi.fn(),
    };
    const resolveUrl = createHseRelayUrlResolver({
      apiUrl: "https://hse-api.nalinor.dev",
      hooks,
    });

    const url = await resolveUrl();
    expect(url).toBe("wss://hse-api.nalinor.dev/v1/ejudge/ws/");
    expect(url).not.toContain("allow-jwt-secret");
    expect(fetchSpy).not.toHaveBeenCalled();

    const transport = createHseWsproxyTransport({
      apiUrl: "https://hse-api.nalinor.dev",
      assetsBaseUrl: "/bj/curl/",
      hooks,
    });
    expect(transport.kind).toBe("wsproxy");
    transport.dispose();
  });
});

const emitConnectionError = (worker: FakeWorker, id: number, code = 7): void => {
  worker.emitMessage({
    type: "error",
    id,
    errorKind: "offline",
    retryable: true,
    reason: `curl_${String(code)}`,
    curlCode: code,
  });
};

const failingWorker = (code = 7) => {
  const worker = new FakeWorker();
  const post = worker.postMessage.bind(worker);
  worker.postMessage = (message) => {
    post(message);
    if (message.type === "send") {
      queueMicrotask(() => {
        emitConnectionError(worker, message.id, code);
      });
    }
  };
  const createWorker = () => {
    queueMicrotask(() => {
      worker.emitMessage({ type: "ready" });
    });
    return worker as unknown as Worker;
  };
  return { worker, createWorker };
};

describe("relay recovery", () => {
  const url = "https://contest.solutions/";
  const relay = "wss://api.test/v1/ejudge/ws/";

  it.each([
    ["POST", 18, 0],
    ["GET", 18, 0],
    ["GET", 7, 1],
  ] as const)("limits %s after curl_%i to %i replay(s)", async (method, code, repeats) => {
    const { worker, createWorker } = failingWorker(code);
    const recover = vi.fn().mockResolvedValue(true);
    const transport = createWsproxyTransport({
      wsUrl: () => Promise.resolve({ url: relay, recover }),
      assetsBaseUrl: "/bj/curl/",
      createWorker,
    });
    await expect(transport.send({ method, url })).rejects.toMatchObject({
      kind: "offline",
      retryable: repeats === 0,
      cause: `curl_${String(code)}`,
    });
    expect(recover).toHaveBeenCalledTimes(repeats);
    expect(sentRequests(worker)).toHaveLength(1 + repeats);
    transport.dispose();
  });

  it("refreshes after a confirmed POST refusal for the next explicit POST", async () => {
    vi.stubEnv("VITE_CHAT_API_URL", "https://api.test");
    seedChatAuth({
      browserToken: "browser",
      allowanceToken: "cached",
      allowanceExpiresAt: Date.now() + 180_000,
    });
    const refusal = () => Response.json({ code: "relay_allowance_required" }, { status: 401 });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(refusal())
      .mockResolvedValueOnce(
        Response.json({
          allowanceToken: "renewed",
          allowanceExpiresAt: Date.now() + 180_000,
          browserToken: "browser",
          tier: "guest",
          user: null,
        }),
      )
      .mockResolvedValueOnce(refusal());
    const workers: FakeWorker[] = [];
    const transport = createHseWsproxyTransport({
      hooks: { getContainer: () => null, onInteractiveClose: vi.fn(), onInteractiveOpen: vi.fn() },
      assetsBaseUrl: "/bj/curl/",
      createWorker: createReadyWorkerFactory(workers),
    });
    const request = {
      method: "POST",
      url,
      body: new URLSearchParams({ answer: "example" }),
    } as const;
    try {
      const first = captureRejection(transport.send(request));
      await vi.waitFor(() => {
        expect(sentRequests(workers[0])).toHaveLength(1);
      });
      const [worker] = workers;
      if (worker === undefined) {
        throw new Error("Missing test worker");
      }
      emitConnectionError(worker, sentRequests(worker)[0]?.id ?? 1);
      await expect(first).resolves.toMatchObject({
        kind: "offline",
        cause: "curl_7",
        retryable: false,
      });
      expect(fetchSpy).toHaveBeenNthCalledWith(
        2,
        "https://api.test/v1/allowance",
        expect.objectContaining({ credentials: "include", method: "POST" }),
      );
      expect(readStoredAuth().allowanceToken).toBe("renewed");
      expect(sentRequests(worker)).toHaveLength(1);

      const next = transport.send(request);
      await vi.waitFor(() => {
        expect(sentRequests(worker)).toHaveLength(2);
      });
      worker.emitMessage({
        type: "response",
        id: sentRequests(worker)[1]?.id ?? 2,
        status: 200,
        url,
        headers: [],
        body: textBuffer("accepted"),
      });
      expect(await (await next).text()).toBe("accepted");
      expect(fetchSpy).toHaveBeenCalledTimes(2);

      const duringCooldown = captureRejection(transport.send(request));
      await vi.waitFor(() => {
        expect(sentRequests(worker)).toHaveLength(3);
      });
      emitConnectionError(worker, sentRequests(worker)[2]?.id ?? 3);
      await expect(duringCooldown).resolves.toMatchObject({ kind: "offline", retryable: false });
      expect(requestTurnstileToken).toHaveBeenCalledOnce();
      expect(fetchSpy).toHaveBeenCalledTimes(3);
      expect(sentRequests(worker)).toHaveLength(3);
    } finally {
      transport.dispose();
    }
  });

  it("gives the replay attempt a fresh timeout budget after relay recovery", async () => {
    vi.useFakeTimers();
    const { worker, createWorker } = failingWorker();
    const recovery = Promise.withResolvers<boolean>();
    const transport = createWsproxyTransport({
      wsUrl: () => Promise.resolve({ url: relay, recover: () => recovery.promise }),
      assetsBaseUrl: "/bj/curl/",
      createWorker,
    });
    const outcome = captureRejection(transport.send({ method: "GET", url, timeoutMs: 200 }));
    await vi.advanceTimersByTimeAsync(150);
    recovery.resolve(true);
    await expect(outcome).resolves.toMatchObject({ kind: "offline", retryable: false });
    expect(sentRequests(worker).map((request) => request.timeoutMs)).toEqual([200, 200]);
    transport.dispose();
  });

  it("replays a read-only POST with its body after relay recovery", async () => {
    const workers: FakeWorker[] = [];
    const transport = createWsproxyTransport({
      wsUrl: () => Promise.resolve({ url: relay, recover: () => Promise.resolve(true) }),
      assetsBaseUrl: "/bj/curl/",
      createWorker: createReadyWorkerFactory(workers),
    });
    try {
      const form = new URLSearchParams({ action: "contest-status-json", json: "1" });
      const send = transport.send({ method: "POST", url, body: form, isReadOnly: true });
      await vi.waitFor(() => {
        expect(sentRequests(workers[0])).toHaveLength(1);
      });
      const [worker] = workers;
      if (worker === undefined) {
        throw new Error("Missing test worker");
      }
      emitConnectionError(worker, sentRequests(worker)[0]?.id ?? 1);
      await vi.waitFor(() => {
        expect(sentRequests(workers[0])).toHaveLength(2);
      });
      const replayed = sentRequests(workers[0])[1];
      expect(new TextDecoder().decode(replayed?.body ?? new ArrayBuffer(0))).toBe(form.toString());
      workers[0]?.emitMessage({
        type: "response",
        id: replayed?.id ?? 2,
        status: 200,
        url,
        headers: [],
        body: textBuffer("status"),
      });
      expect(await (await send).text()).toBe("status");
    } finally {
      transport.dispose();
    }
  });

  it.each(["pending", "response"] as const)(
    "reports a non-retryable timeout after replay with a %s",
    async (secondAttempt) => {
      vi.useFakeTimers();
      const workers: FakeWorker[] = [];
      const transport = createWsproxyTransport({
        wsUrl: () => Promise.resolve({ url: relay, recover: () => Promise.resolve(true) }),
        assetsBaseUrl: "/bj/curl/",
        createWorker: createReadyWorkerFactory(workers),
      });
      try {
        const send = transport.send({ method: "GET", url, timeoutMs: 200 });
        const outcome = captureRejection(send);
        await vi.advanceTimersByTimeAsync(150);
        const [first] = sentRequests(workers[0]);
        workers[0]?.emitMessage({
          type: "error",
          id: first?.id ?? 1,
          errorKind: "offline",
          retryable: true,
          reason: "curl_7",
          curlCode: 7,
        });
        await vi.advanceTimersByTimeAsync(0);
        const requests = sentRequests(workers[0]);
        expect(requests.map((request) => request.timeoutMs)).toEqual([200, 200]);

        if (secondAttempt === "response") {
          workers[0]?.emitMessage({
            type: "response",
            id: requests[1]?.id ?? 2,
            status: 200,
            url,
            headers: [],
            body: textBuffer("synthetic response"),
          });
        }
        const response = secondAttempt === "response" ? await send : undefined;
        await vi.advanceTimersByTimeAsync(200);
        const error =
          response === undefined ? await outcome : await captureRejection(response.text());
        expect(error).toMatchObject({
          kind: "timeout",
          retryable: false,
          message: "timeout (200 ms)",
        });
        expect(sentRequests(workers[0])).toHaveLength(2);
      } finally {
        transport.dispose();
      }
    },
  );

  it.each([
    ["GET", "timeout", { kind: "timeout" }],
    ["GET", "abort", { name: "AbortError" }],
    ["GET", "dispose", { kind: "offline", retryable: false }],
    ["POST", "timeout", { kind: "timeout", retryable: false }],
    ["POST", "abort", { name: "AbortError" }],
    ["POST", "dispose", { kind: "offline", retryable: false }],
  ] as const)("stops %s recovery on %s", async (method, stop, expected) => {
    vi.useFakeTimers();
    const { worker, createWorker } = failingWorker();
    const recovery = Promise.withResolvers<boolean>();
    const canRecover = vi.fn((_signal: AbortSignal) => recovery.promise);
    const transport = createWsproxyTransport({
      wsUrl: () => Promise.resolve({ url: relay, recover: canRecover }),
      assetsBaseUrl: "/bj/curl/",
      createWorker,
    });
    const caller = new AbortController();
    const outcome = captureRejection(
      transport.send({ method, url, timeoutMs: 200 }, caller.signal),
    );
    await vi.advanceTimersByTimeAsync(150);
    expect(canRecover).toHaveBeenCalledOnce();
    if (stop === "dispose") {
      transport.dispose();
    } else if (stop === "abort") {
      caller.abort();
    } else {
      await vi.advanceTimersByTimeAsync(50);
    }
    await expect(outcome).resolves.toMatchObject(expected);
    expect(canRecover.mock.calls[0]?.[0].aborted).toBe(true);
    recovery.resolve(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(sentRequests(worker)).toHaveLength(1);
    transport.dispose();
  });

  it.each([
    ["GET", 200],
    ["GET", 401],
    ["GET", 429],
    ["GET", 503],
    ["POST", 401],
    ["POST", 503],
    ["POST", null],
  ] as const)(
    "keeps %s curl_7 without an explicit relay refusal (HTTP %s)",
    async (method, status) => {
      vi.stubEnv("VITE_CHAT_API_URL", "https://api.test");
      globalThis.localStorage.setItem(
        "hse_chat_auth",
        JSON.stringify({
          browserToken: "browser",
          sessionToken: null,
          tier: "guest",
          user: null,
          allowanceToken: "cached",
          allowanceExpiresAt: Date.now() + 180_000,
        }),
      );
      const probe = vi.spyOn(globalThis, "fetch");
      if (status === null) {
        probe.mockRejectedValue(new TypeError("fetch failed"));
      } else {
        probe.mockResolvedValue(Response.json({ code: "other" }, { status }));
      }
      const onChecking = vi.fn();
      const { worker, createWorker } = failingWorker();
      const transport = createHseWsproxyTransport({
        hooks: {
          getContainer: () => null,
          onInteractiveClose: vi.fn(),
          onInteractiveOpen: vi.fn(),
        },
        assetsBaseUrl: "/bj/curl/",
        createWorker,
        onChecking,
      });
      await expect(transport.send({ method, url })).rejects.toMatchObject({
        kind: "offline",
        cause: "curl_7",
        retryable: true,
      });
      expect(probe).toHaveBeenCalledExactlyOnceWith(
        "https://api.test/v1/ejudge/ws/",
        expect.objectContaining({ credentials: "include", redirect: "error" }),
      );
      expect(onChecking).not.toHaveBeenCalled();
      expect(sentRequests(worker)).toHaveLength(1);
      transport.dispose();
    },
  );
});

it("gets relay access without loading account hints for a signed-in browser", async () => {
  vi.stubEnv("VITE_CHAT_API_URL", "https://api.test");
  const user = { id: 1, name: "One" };
  seedChatAuth({
    browserToken: "browser",
    sessionToken: "session",
    user,
    tier: "student",
    maxQuestionChars: 4400,
  });
  const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
    Response.json({
      browserToken: "browser",
      allowanceToken: "shared",
      allowanceExpiresAt: Date.now() + 1_800_000,
    }),
  );
  const resolve = createHseRelayUrlResolver({
    hooks: { getContainer: () => null, onInteractiveClose: vi.fn(), onInteractiveOpen: vi.fn() },
  });
  expect(await resolve()).toBe("wss://api.test/v1/ejudge/ws/");
  expect(spy).toHaveBeenCalledExactlyOnceWith(
    "https://api.test/v1/allowance",
    expect.objectContaining({ method: "POST" }),
  );
  expect(spy.mock.calls[0]?.[1]?.body).toContain('"browserOnly":true');
  expect(spy.mock.calls[0]?.[1]?.body).not.toContain("sessionToken");
  expect(new Headers(spy.mock.calls[0]?.[1]?.headers).has("X-Session-Token")).toBe(false);
  expect(readStoredAuth()).toMatchObject({
    sessionToken: "session",
    tier: "student",
    user,
    allowanceToken: "shared",
  });
  expect(readStoredAuth().maxQuestionChars).toBeUndefined();
});
