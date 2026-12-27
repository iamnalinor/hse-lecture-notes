import { afterEach, describe, expect, it, vi } from "vitest";

import { downloadAll } from "#web/api/offline-cache.ts";
import { HASH_HEADER, type OfflineManifest, UNSAVED_HEADER } from "#web/domain/offline.ts";

const FILES = Array.from({ length: 10 }, (_, at) => `data/${String(at)}.html`);
const MANIFEST: OfflineManifest = {
  docs: [{ files: FILES, id: "algebra/01", kind: "notes" }],
  files: Object.fromEntries(FILES.map((file) => [file, `hash of ${file}`])),
  precache: [],
  version: "v1",
};

/**
Answers from `answer` and records, for each request, its address and headers. Like the worker's cache,
it keeps every file that answered 200 under the hash the manifest names for it, unless the answer says
the file was not kept.
*/
const stubNetwork = (answer: (path: string, signal: AbortSignal) => Promise<Response>) => {
  const requests: { readonly headers: Headers | undefined; readonly url: string }[] = [];
  const kept = new Map<string, Response>();
  vi.stubGlobal("caches", {
    open: () =>
      Promise.resolve({ match: (key: string) => Promise.resolve(kept.get(key)?.clone()) }),
  });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    requests.push({ headers, url });
    const response = await answer(url, init?.signal ?? new AbortController().signal);
    if (response.ok && !response.headers.has(UNSAVED_HEADER)) {
      const stored = new Headers(response.headers);
      stored.set(HASH_HEADER, MANIFEST.files[url.slice(url.indexOf("data/"))] ?? "");
      kept.set(url, new Response(await response.arrayBuffer(), { headers: stored }));
      return new Response("text");
    }
    return response;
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
  it("marks its requests as the page's download, without the mark of the background", async () => {
    const requests = stubNetwork(() => Promise.resolve(new Response("text")));
    await downloadAll(MANIFEST, () => undefined);
    expect(requests).toHaveLength(FILES.length);
    for (const { headers } of requests) {
      expect(headers?.get("x-offline-download")).toBe("1");
      expect(headers?.has("x-offline-background")).toBe(false);
    }
  });

  it("fails and says why when the worker did not keep a file it served", async () => {
    stubNetwork((url) =>
      Promise.resolve(
        url.endsWith("/0.html")
          ? new Response("text", { headers: { [UNSAVED_HEADER]: "storage" } })
          : new Response("text"),
      ),
    );
    await expect(downloadAll(MANIFEST, () => undefined)).rejects.toThrow("не хватило места");
  });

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
