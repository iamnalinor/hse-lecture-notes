import { afterEach, describe, expect, it, vi } from "vitest";

import type { OfflineManifest } from "#web/domain/offline.ts";

import { downloadAll } from "#web/api/offline-cache.ts";

const FILES = Array.from({ length: 10 }, (_, at) => `data/${String(at)}.html`);
const MANIFEST: OfflineManifest = {
  docs: [{ files: FILES, id: "algebra/01", kind: "notes" }],
  files: Object.fromEntries(FILES.map((file) => [file, `hash of ${file}`])),
  precache: [],
  version: "v1",
};

const stubNetwork = (answer: (path: string, signal: AbortSignal) => Promise<Response>) => {
  const requests: string[] = [];
  vi.stubGlobal("caches", {
    open: () => Promise.resolve({ match: () => Promise.resolve(undefined) }),
  });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    requests.push(url);
    return await answer(url, init?.signal ?? new AbortController().signal);
  });
  return requests;
};

const later = async (): Promise<void> => {
  await new Promise((resolve) => {
    setTimeout(resolve, 5);
  });
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("downloadAll", () => {
  it("stops the parallel downloads after the first failed file", async () => {
    const requests = stubNetwork(async (url, signal) => {
      if (url.endsWith("/0.html")) {
        return new Response("", { status: 404 });
      }
      await later();
      signal.throwIfAborted();
      return new Response("text");
    });
    const onProgress = vi.fn<(done: number, total: number) => void>();

    await expect(downloadAll(MANIFEST, onProgress)).rejects.toThrow("data/0.html: HTTP 404");
    const requested = requests.length;
    const reported = onProgress.mock.calls.length;
    await later();
    await later();

    expect(requested).toBe(4);
    expect(requests).toHaveLength(requested);
    expect(onProgress).toHaveBeenCalledTimes(reported);
  });

  it("aborts the other downloads in the tick a file fails, before they report or ask for more", async () => {
    const requests = stubNetwork((url) =>
      Promise.resolve(
        url.endsWith("/0.html") ? new Response("", { status: 404 }) : new Response("text"),
      ),
    );
    const onProgress = vi.fn<(done: number, total: number) => void>();

    await expect(downloadAll(MANIFEST, onProgress)).rejects.toThrow("data/0.html: HTTP 404");
    expect(requests).toHaveLength(4);
    expect(onProgress).toHaveBeenCalledTimes(1);
  });

  it("downloads every missing file and reports the whole progress", async () => {
    const requests = stubNetwork(() => Promise.resolve(new Response("text")));
    const onProgress = vi.fn<(done: number, total: number) => void>();
    await downloadAll(MANIFEST, onProgress);

    expect(requests).toHaveLength(FILES.length);
    expect(onProgress).toHaveBeenLastCalledWith(FILES.length, FILES.length);
  });
});
