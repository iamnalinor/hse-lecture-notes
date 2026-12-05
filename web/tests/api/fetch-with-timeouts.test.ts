import { afterEach, expect, it, vi } from "vitest";

import { fetchHeaders, fetchWithTimeouts } from "#web/api/fetch-with-timeouts.ts";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("resets the body timeout on progress and aborts a stalled read", async () => {
  vi.useFakeTimers();
  let send: (() => void) | undefined;
  vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) =>
    Promise.resolve(
      new Response(
        new ReadableStream({
          start(stream) {
            send = () => {
              stream.enqueue(new Uint8Array([1]));
            };
            init?.signal?.addEventListener("abort", () => {
              stream.error(new Error("stalled"));
            });
          },
        }),
      ),
    ),
  );
  const response = await fetchWithTimeouts("/data", {}, 4000);
  const completed = Promise.allSettled([response.arrayBuffer()]);
  for (let at = 0; at < 3; at += 1) {
    await vi.advanceTimersByTimeAsync(15_000);
    send?.();
  }
  await vi.advanceTimersByTimeAsync(30_000);
  expect(await completed).toEqual([{ status: "rejected", reason: new Error("stalled") }]);
});

it("forwards caller cancellation both before fetching and after receiving headers", async () => {
  const caller = new AbortController();
  const reason = new Error("cancelled by reader");
  vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) => {
    const signal = init?.signal;
    if (signal?.aborted === true) {
      return Promise.reject(signal.reason instanceof Error ? signal.reason : new Error("aborted"));
    }
    return Promise.resolve(
      new Response(
        new ReadableStream({
          start(stream) {
            signal?.addEventListener("abort", () => {
              stream.error(signal.reason);
            });
          },
        }),
      ),
    );
  });
  const response = await fetchWithTimeouts("/data", { signal: caller.signal }, 4000);
  const completed = response.text();
  caller.abort(reason);
  await expect(fetchWithTimeouts("/data", { signal: caller.signal }, 4000)).rejects.toBe(reason);
  await expect(completed).rejects.toBe(reason);
});

it("aborts pending response headers only when the deadline expires", async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const failure = new Error("request aborted");
  vi.spyOn(globalThis, "fetch").mockImplementation(
    (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => {
            reject(failure);
          },
          { once: true },
        );
      }),
  );
  const pending = fetchHeaders("/data", {}, { controller, headerTimeoutMs: 4000 });
  const completed = Promise.allSettled([pending]);
  await vi.advanceTimersByTimeAsync(3999);
  expect(controller.signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(await completed).toEqual([{ status: "rejected", reason: failure }]);
});

it("clears the deadline once headers arrive", async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const response = new Response("body");
  vi.spyOn(globalThis, "fetch").mockResolvedValue(response);
  expect(await fetchHeaders("/data", {}, { controller, headerTimeoutMs: 4000 })).toBe(response);
  await vi.advanceTimersByTimeAsync(4001);
  expect(controller.signal.aborted).toBe(false);
});
