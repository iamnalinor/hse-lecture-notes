import { afterEach, expect, mock, spyOn, test } from "bun:test";

import { resolveRecords } from "../../../scripts/integrity/dns-transport.ts";
import { github } from "../../../scripts/integrity/github.ts";
import {
  retryNetwork,
  TransientError,
  transportFailure,
  verificationDeadline,
} from "../../../scripts/integrity/retry.ts";
import {
  checkFile,
  IntegrityMismatch,
  readEvidence,
} from "../../../scripts/integrity/site-fetch.ts";
import { readInRounds } from "../../../scripts/integrity/site-rounds.ts";
import { rejectionMessage } from "../../support/rejection-message.ts";

const origin = "https://example.test";
const wasm = {
  path: "/native.clang.wasm.gz",
  file: "native.clang.wasm.gz",
  digest: Bun.SHA256.hash("expected", "hex"),
  status: 200,
};
const other = { ...wasm, path: "/other.js", file: "other.js" };
const ok = () => new Response("expected");
const timeout = () => new DOMException("", "TimeoutError");

afterEach(() => {
  mock.restore();
});

function clock() {
  let now = verificationDeadline - 480_000;
  const sleeps: number[] = [];
  spyOn(Date, "now").mockImplementation(() => now);
  spyOn(Bun, "sleep").mockImplementation((delay) => {
    sleeps.push(Number(delay));
    now += Number(delay);
    return Promise.resolve();
  });
  return {
    sleeps,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

function mockFetch() {
  return spyOn(
    globalThis as { fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> },
    "fetch",
  );
}

function runFiles(
  checks = [wasm],
  confirm = async () => {
    await Promise.resolve();
  },
) {
  return readInRounds(checks, {
    confirm,
    read: async (check, round) => {
      await checkFile(origin, check, { fresh: round > 0 });
    },
    warn: () => undefined,
  });
}

test("retries only the lost file after the first pass, without reusing connections", async () => {
  const { sleeps } = clock();
  const requests: string[] = [];
  const fetcher = mockFetch().mockImplementation((url) => {
    requests.push(url instanceof Request ? url.url : url.toString());
    if (requests.length === 1) {
      return Promise.reject(timeout());
    }
    if (requests.length === 3) {
      const body = new ReadableStream({
        start: (controller) => {
          controller.error(Object.assign(new TypeError("reset"), { code: "ECONNRESET" }));
        },
      });
      return Promise.resolve(new Response(body));
    }
    return Promise.resolve(ok());
  });
  await runFiles([wasm, other]);
  expect(requests).toEqual([wasm, other, wasm, wasm].map((check) => origin + check.path));
  expect(fetcher.mock.calls.slice(2).map(([, init]) => init?.keepalive)).toEqual([false, false]);
  expect(sleeps).toHaveLength(2);
  expect(sleeps[1]).toBeGreaterThan(sleeps[0] ?? 0);
});

test("six failed site attempts have growing, jittered pauses and enough time for large files", async () => {
  const { sleeps } = clock();
  const limits = spyOn(AbortSignal, "timeout");
  const fetcher = mockFetch().mockRejectedValue(timeout());
  expect(await rejectionMessage(runFiles())).toContain("Could not verify 1");
  expect(fetcher).toHaveBeenCalledTimes(6);
  expect(limits.mock.calls.map(([ms]) => ms)).toEqual(Array.from({ length: 6 }, () => 55_000));
  expect(sleeps).toHaveLength(5);
  for (const [index, ms] of sleeps.entries()) {
    expect(ms).toBeGreaterThanOrEqual(3000 * 2 ** index);
    expect(ms).toBeLessThanOrEqual(3750 * 2 ** index);
  }
});

test("Retry-After counts from the response, not from the end of a long pass", async () => {
  const { sleeps, advance } = clock();
  const fetcher = mockFetch()
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "360" } }))
    .mockImplementationOnce(async () => {
      // Let the concurrent 429 be recorded before the slow file finishes.
      await new Promise((resolve) => setImmediate(resolve));
      advance(130_000);
      return ok();
    })
    .mockImplementation(() => Promise.resolve(ok()));
  await runFiles([wasm, other]);
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(sleeps).toEqual([230_000]);
});

test("Retry-After also covers the time spent confirming the deployment", async () => {
  const { sleeps, advance } = clock();
  mockFetch()
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "60" } }))
    .mockResolvedValueOnce(new Response("old"))
    .mockImplementation(() => Promise.resolve(ok()));
  await runFiles([wasm, other], () => {
    advance(15_000);
    return Promise.resolve();
  });
  expect(sleeps).toEqual([45_000]);
});

test("HTTP 408 from the site is retried like a lost connection", async () => {
  clock();
  const fetcher = mockFetch()
    .mockResolvedValueOnce(new Response(null, { status: 408 }))
    .mockImplementation(() => Promise.resolve(ok()));
  await runFiles();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

test("clips a request to the remaining eight-minute budget and never sleeps past it", async () => {
  const { sleeps, advance } = clock();
  const limits = spyOn(AbortSignal, "timeout");
  advance(479_000);
  const fetcher = mockFetch().mockRejectedValue(timeout());
  const message = await rejectionMessage(runFiles());
  expect(message).toContain("deadline");
  expect(message).toContain("0/1");
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(limits.mock.calls[0]?.[0]).toBeLessThanOrEqual(1000);
  expect(sleeps).toEqual([]);
});

test("the deadline reports progress across all passes", async () => {
  const { advance } = clock();
  mockFetch()
    .mockResolvedValueOnce(ok())
    .mockRejectedValueOnce(timeout())
    .mockImplementation(() => {
      advance(480_000);
      return Promise.reject(timeout());
    });
  const message = await rejectionMessage(runFiles([wasm, other]));
  expect(message).toContain("deadline");
  expect(message).toContain("1/2");
});

test("a transport retry cannot grant a fourth read to a digest or MIME mismatch", async () => {
  for (const wrong of [
    () => new Response("bad bytes"),
    () => new Response("expected", { headers: { "content-type": "text/html" } }),
  ]) {
    const { sleeps } = clock();
    const confirm = mock(() => Promise.resolve());
    const fetcher = mockFetch()
      .mockResolvedValueOnce(wrong())
      .mockResolvedValueOnce(wrong())
      .mockRejectedValueOnce(timeout())
      .mockImplementation(() => Promise.resolve(ok()));
    await expect(runFiles([wasm], confirm)).rejects.toBeInstanceOf(IntegrityMismatch);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([5000, 10_000]);
    mock.restore();
  }
});

test("the existing deployment confirmation may clear stale bytes, even alongside a timeout", async () => {
  clock();
  const confirm = mock(() => Promise.resolve());
  const fetcher = mockFetch()
    .mockResolvedValueOnce(new Response("old"))
    .mockRejectedValueOnce(timeout())
    .mockImplementation(() => Promise.resolve(ok()));
  await runFiles([wasm, other], confirm);
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledTimes(4);
});

test("a mismatch first seen late cannot be retried away or hidden by a deployment lookup failure", async () => {
  clock();
  const fetcher = mockFetch()
    .mockRejectedValueOnce(timeout())
    .mockRejectedValueOnce(timeout())
    .mockResolvedValueOnce(new Response("old"))
    .mockImplementation(() => Promise.resolve(ok()));
  await expect(runFiles()).rejects.toBeInstanceOf(IntegrityMismatch);
  expect(fetcher).toHaveBeenCalledTimes(3);
  fetcher.mockResolvedValueOnce(new Response("old"));
  await expect(runFiles([wasm], () => Promise.reject(timeout()))).rejects.toBeInstanceOf(
    IntegrityMismatch,
  );
});

test("proofs retry a lost response but never a partial response", async () => {
  clock();
  const fetcher = mockFetch()
    .mockRejectedValueOnce(timeout())
    .mockResolvedValueOnce(ok())
    .mockResolvedValueOnce(new Response("expected", { status: 206 }));
  expect((await readEvidence(origin, "/proof", 100)).digest).toBe(wasm.digest);
  expect(await rejectionMessage(readEvidence(origin, "/proof", 100))).toContain("HTTP 206");
  expect(fetcher).toHaveBeenCalledTimes(3);
});

test("HTML in place of a proof is a mismatch before a stalled body can time out", async () => {
  const { sleeps } = clock();
  let reads = 0;
  const fetcher = mockFetch().mockImplementation(() => {
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          reads++;
          controller.error(timeout());
        },
      },
      { highWaterMark: 0 },
    );
    return Promise.resolve(
      new Response(body, { headers: { "Content-Type": "Text/HTML; charset=utf-8" } }),
    );
  });
  for (const path of ["/SHA256SUMS", "/SHA256SUMS.sigstore.json", "/build-info.json"]) {
    await expect(readEvidence(origin, path, 100)).rejects.toBeInstanceOf(IntegrityMismatch);
  }
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(reads).toBe(0);
  expect(sleeps).toEqual([]);
});

test("retries a resolver timeout but keeps a negative DNS answer in Node and Bun", async () => {
  const { sleeps } = clock();
  for (const code of ["ENODATA", "DNS_ENOTFOUND"]) {
    const query = mock()
      .mockRejectedValueOnce(timeout())
      .mockRejectedValueOnce(Object.assign(new Error("No records"), { code }))
      .mockResolvedValueOnce(["example.test"]);
    const result = retryNetwork(async () => await resolveRecords("example.test", query));
    expect(await rejectionMessage(result)).toContain(code);
    expect(query).toHaveBeenCalledTimes(2);
  }
  expect(sleeps).toHaveLength(2);
});

test("GitHub retries a reset and a 503 with Retry-After, then parses the response", async () => {
  const { sleeps } = clock();
  const fetcher = mockFetch()
    .mockRejectedValueOnce(new TypeError("fetch failed", { cause: { code: "ECONNRESET" } }))
    .mockResolvedValueOnce(new Response(null, { status: 503, headers: { "Retry-After": "9" } }))
    .mockResolvedValueOnce(Response.json({ ok: true }));
  expect(await github("/test")).toEqual({ ok: true });
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(sleeps[1]).toBe(9000);
});

test("honors GitHub rate-limit resets and HTTP dates without retrying too early", async () => {
  const { sleeps } = clock();
  const reset = Math.ceil(Date.now() / 1000) + 10;
  mockFetch()
    .mockResolvedValueOnce(
      new Response(null, {
        status: 403,
        headers: {
          "X-RateLimit-Remaining": "0",
          "X-RateLimit-Reset": String(reset),
          "Retry-After": "1",
        },
      }),
    )
    .mockResolvedValueOnce(
      new Response(null, {
        status: 429,
        headers: {
          "Retry-After": new Date((reset + 12) * 1000).toUTCString(),
        },
      }),
    )
    .mockResolvedValueOnce(Response.json(true));
  expect(await github("/test")).toBe(true);
  expect(sleeps[0]).toBeGreaterThanOrEqual(10_000);
  expect(sleeps[1]).toBe(12_000);
});

test("no retry on other 4xx, malformed JSON or a rate limit beyond the deadline", async () => {
  const { sleeps } = clock();
  const fetcher = mockFetch();
  for (const status of [400, 401, 403, 404, 408, 422, 429]) {
    const headers = new Headers();
    if (status === 429) {
      headers.set("Retry-After", "600");
    }
    fetcher.mockResolvedValueOnce(new Response(null, { status, headers }));
    expect(await rejectionMessage(github("/test"))).toContain(`HTTP ${status}`);
  }
  fetcher.mockResolvedValueOnce(new Response("bad"));
  expect(await rejectionMessage(github("/test"))).toContain("invalid JSON");
  expect(fetcher).toHaveBeenCalledTimes(8);
  expect(sleeps).toEqual([]);
});

test("only known Bun and Node connection errors can delay an alert", () => {
  for (const code of [
    "ECONNRESET",
    "ECONNREFUSED",
    "ETIMEDOUT",
    "EAI_AGAIN",
    "ENOTFOUND",
    "DNS_ETIMEOUT",
    "UND_ERR_SOCKET",
    "UND_ERR_HEADERS_TIMEOUT",
    "UND_ERR_BODY_TIMEOUT",
  ]) {
    const error = Object.assign(new TypeError("fetch failed"), { code });
    expect(transportFailure("request", error)).toBeInstanceOf(TransientError);
    expect(
      transportFailure("request", new TypeError("terminated", { cause: error })),
    ).toBeInstanceOf(TransientError);
  }
  for (const error of [
    new TypeError("fetch failed"),
    { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" },
    new TypeError("fetch failed", { cause: { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" } }),
    { code: "UNKNOWN", cause: { code: "ECONNRESET" } },
    new DOMException("", "AbortError"),
  ]) {
    expect(transportFailure("request", error)).not.toBeInstanceOf(TransientError);
  }
});
