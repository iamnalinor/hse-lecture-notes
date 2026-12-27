import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  cacheNames,
  contentHash,
  HASH_HEADER,
  MANIFEST_PATH,
  type OfflineManifest,
} from "#web/domain/offline.ts";

const ORIGIN = "https://notes.test";
const VERSION = "v1";
const DOC = "data/notes/algebra/01";
const FIGURES = Array.from({ length: 6 }, (_, at) => `${DOC}/fig/${String(at)}.svg`);
const FILES = [`${DOC}/meta.json`, `${DOC}/fragment.html`, ...FIGURES];

const urlOf = (path: string): string => `${ORIGIN}/${path}`;
const bodyOf = (path: string): string => `body of ${path}`;

const hashOf = async (text: string): Promise<string> =>
  await contentHash(new TextEncoder().encode(text));

class FakeCache {
  readonly entries = new Map<string, Response>();

  match(key: Request | string): Promise<Response | undefined> {
    return Promise.resolve(this.entries.get(typeof key === "string" ? key : key.url)?.clone());
  }

  put(key: Request | string, response: Response): Promise<void> {
    this.entries.set(typeof key === "string" ? key : key.url, response);
    return Promise.resolve();
  }
}

class FakeCacheStorage {
  readonly stores = new Map<string, FakeCache>();

  has(name: string): Promise<boolean> {
    return Promise.resolve(this.stores.has(name));
  }

  open(name: string): Promise<FakeCache> {
    const cache = this.stores.get(name) ?? new FakeCache();
    this.stores.set(name, cache);
    return Promise.resolve(cache);
  }

  keys(): Promise<string[]> {
    return Promise.resolve([...this.stores.keys()]);
  }

  delete(name: string): Promise<boolean> {
    return Promise.resolve(this.stores.delete(name));
  }
}

/** What the worker needs from its global scope, with one saved manifest and a counted network. */
const startWorker = async (served: (path: string) => string = bodyOf) => {
  const hashes = await Promise.all(
    FILES.map(async (file) => [file, await hashOf(bodyOf(file))] as const),
  );
  const manifest: OfflineManifest = {
    docs: [{ files: FILES, id: "algebra/01", kind: "notes" }],
    files: Object.fromEntries(hashes),
    precache: [],
    version: VERSION,
  };
  const storage = new FakeCacheStorage();
  const cache = await storage.open(cacheNames("/").main);
  await cache.put(urlOf(MANIFEST_PATH), Response.json(manifest));

  const network = { active: 0, peak: 0, requests: [] as string[] };
  type FetchHandler = (event: unknown) => void;
  const listeners = new Map<string, FetchHandler>();
  vi.stubGlobal("VERSION", VERSION);
  vi.stubGlobal("caches", storage);
  vi.stubGlobal("self", {
    addEventListener: (type: string, listener: FetchHandler) => listeners.set(type, listener),
    clients: { claim: () => Promise.resolve(), matchAll: () => Promise.resolve([]) },
    registration: { scope: `${ORIGIN}/` },
  });
  vi.stubGlobal("fetch", async (url: string) => {
    network.requests.push(url);
    network.active += 1;
    network.peak = Math.max(network.peak, network.active);
    await new Promise((resolve) => {
      setTimeout(resolve, 2);
    });
    network.active -= 1;
    return new Response(served(url.slice(ORIGIN.length + 1)));
  });
  await import("../../sw/service-worker.ts");

  const request = async (path: string): Promise<string> => {
    const background: Promise<unknown>[] = [];
    const answers: Promise<Response>[] = [];
    listeners.get("fetch")?.({
      clientId: "tab",
      request: new Request(urlOf(path)),
      respondWith: (response: Promise<Response>) => {
        answers.push(response);
      },
      waitUntil: (work: Promise<unknown>) => {
        background.push(work);
      },
    });
    const [response] = await Promise.all(answers);
    const text = (await response?.text()) ?? "";
    await Promise.all(background);
    return text;
  };
  const activate = async (): Promise<void> => {
    const work: Promise<unknown>[] = [];
    listeners.get("activate")?.({
      waitUntil: (promise: Promise<unknown>) => {
        work.push(promise);
      },
    });
    await Promise.all(work);
  };
  return { activate, cache, network, request, storage };
};

beforeEach(() => {
  vi.resetModules();
});

describe("activation", () => {
  it("drops the cache of the unscoped workers, but only on the root site", async () => {
    const { activate, storage } = await startWorker();
    await storage.open("hse-notes");
    await storage.open(`${cacheNames("/").stagePrefix}${VERSION}`);
    await activate();
    expect([...storage.stores.keys()]).toEqual([cacheNames("/").main]);
  });
});

describe("opening a document", () => {
  it("downloads each of its files once although the page asks for two of them in parallel", async () => {
    const { cache, network, request } = await startWorker();
    const [meta, fragment] = await Promise.all(
      FILES.slice(0, 2).map(async (file) => await request(file)),
    );

    expect(meta).toBe(bodyOf(`${DOC}/meta.json`));
    expect(fragment).toBe(bodyOf(`${DOC}/fragment.html`));
    expect(network.requests).toHaveLength(FILES.length);
    expect(new Set(network.requests)).toStrictEqual(new Set(FILES.map((file) => urlOf(file))));
    expect(FILES.every((file) => cache.entries.has(urlOf(file)))).toBe(true);
  });

  it("does not flood the network with figures", async () => {
    const { network, request } = await startWorker();
    await request(`${DOC}/meta.json`);

    expect(network.peak).toBeLessThanOrEqual(4);
  });

  it("does not save a figure of another deploy", async () => {
    const [changed = ""] = FIGURES;
    const { cache, request } = await startWorker((path) =>
      path === changed ? "newer figure" : bodyOf(path),
    );
    await request(`${DOC}/meta.json`);

    expect(cache.entries.has(urlOf(changed))).toBe(false);
    expect(cache.entries.has(urlOf(FIGURES[1] ?? ""))).toBe(true);
  });

  it("answers from the cache on the next visit", async () => {
    const { cache, network, request } = await startWorker();
    await request(`${DOC}/meta.json`);
    network.requests.length = 0;

    await expect(request(`${DOC}/meta.json`)).resolves.toBe(bodyOf(`${DOC}/meta.json`));
    expect(network.requests).toStrictEqual([]);
    expect((await cache.match(urlOf(`${DOC}/meta.json`)))?.headers.get(HASH_HEADER)).toBe(
      await hashOf(bodyOf(`${DOC}/meta.json`)),
    );
  });
});
