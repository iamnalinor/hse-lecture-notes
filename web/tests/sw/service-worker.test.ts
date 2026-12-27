import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  cacheNames,
  contentHash,
  DOWNLOAD_HEADER,
  HASH_HEADER,
  MANIFEST_PATH,
  type OfflineManifest,
  UNSAVED_HEADER,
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

  keys(): Promise<Request[]> {
    return Promise.resolve([...this.entries.keys()].map((url) => new Request(url)));
  }

  delete(key: Request | string): Promise<boolean> {
    return Promise.resolve(this.entries.delete(typeof key === "string" ? key : key.url));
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

/**
What the worker needs from its global scope, with one saved manifest and a counted network. With `shell`
the manifest precaches `shell.html` whose content is `shell` (for the install), and the network answers
the manifest itself.
*/
const startWorker = async (served: (path: string) => string = bodyOf, shell?: string) => {
  const hashes = await Promise.all(
    FILES.map(async (file) => [file, await hashOf(bodyOf(file))] as const),
  );
  const manifest: OfflineManifest = {
    docs: [{ files: FILES, id: "algebra/01", kind: "notes" }],
    files: Object.fromEntries(
      shell === undefined ? hashes : [...hashes, ["shell.html", await hashOf(shell)]],
    ),
    precache: shell === undefined ? [] : ["shell.html"],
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
  vi.stubGlobal("fetch", async (target: Request | string) => {
    const url = typeof target === "string" ? target : target.url;
    network.requests.push(url);
    network.active += 1;
    network.peak = Math.max(network.peak, network.active);
    await new Promise((resolve) => {
      setTimeout(resolve, 2);
    });
    network.active -= 1;
    const file = url.slice(ORIGIN.length + 1);
    return new Response(file === MANIFEST_PATH ? JSON.stringify(manifest) : served(file));
  });
  await import("../../sw/service-worker.ts");

  const readResponse = async (path: string, headers?: HeadersInit, isNavigation = false) => {
    const background: Promise<unknown>[] = [];
    const answers: Promise<Response>[] = [];
    const request = new Request(urlOf(path), headers === undefined ? {} : { headers });
    if (isNavigation) {
      Object.defineProperty(request, "mode", { value: "navigate" });
    }
    listeners.get("fetch")?.({
      clientId: "tab",
      request,
      respondWith: (response: Promise<Response>) => {
        answers.push(response);
      },
      waitUntil: (work: Promise<unknown>) => {
        background.push(work);
      },
    });
    const [response] = await Promise.all(answers);
    await Promise.all(background);
    return response;
  };
  const request = async (path: string, headers?: HeadersInit): Promise<string> => {
    return (await (await readResponse(path, headers))?.text()) ?? "";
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
  const install = async (): Promise<void> => {
    const work: Promise<unknown>[] = [];
    listeners.get("install")?.({
      waitUntil: (promise: Promise<unknown>) => {
        work.push(promise);
      },
    });
    await Promise.all(work);
  };
  return { activate, cache, install, network, request, readResponse, storage };
};

beforeEach(() => {
  vi.resetModules();
});

describe("installation", () => {
  it("does not install while the CDN serves another deploy's shell, and installs once it serves this one", async () => {
    const stage = `${cacheNames("/").stagePrefix}${VERSION}`;
    // Until the deploy reaches the CDN, its shell.html is still the previous one.
    let isCdnStale = true;
    const shellOnTheCdn = (path: string): string => {
      if (path !== "shell.html") {
        return bodyOf(path);
      }
      return isCdnStale ? "old shell" : "new shell";
    };
    const { activate, cache, install, storage } = await startWorker(shellOnTheCdn, "new shell");

    await expect(install()).rejects.toThrow("not the content of the manifest");
    expect((await storage.open(stage)).entries.has(urlOf("shell.html"))).toBe(false);
    expect(cache.entries.has(urlOf("shell.html"))).toBe(false);

    isCdnStale = false;
    await install();
    expect(
      (await storage.open(stage)).entries.get(urlOf("shell.html"))?.headers.get(HASH_HEADER),
    ).toBe(await hashOf("new shell"));
    await activate();
    expect(cache.entries.get(urlOf("shell.html"))?.headers.get(HASH_HEADER)).toBe(
      await hashOf("new shell"),
    );
  });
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

describe("the manifest", () => {
  it("reads it again after a failed read instead of failing every request", async () => {
    const { cache, request } = await startWorker();
    const read = cache.match.bind(cache);
    let isBroken = true;
    cache.match = (key: Request | string) => {
      if (isBroken) {
        isBroken = false;
        return Promise.reject(new Error("storage is unavailable"));
      }
      return read(key);
    };

    // The first request goes to the network; the second is served as a known file.
    expect(await request(`${DOC}/meta.json`)).toBe(bodyOf(`${DOC}/meta.json`));
    expect(await request(`${DOC}/meta.json`)).toBe(bodyOf(`${DOC}/meta.json`));
  });
});

describe("the page's download", () => {
  it("does not start its own download of a document the page is downloading itself", async () => {
    const { network, request } = await startWorker();
    const headers = { "x-offline-download": "1" };

    await request(`${DOC}/meta.json`, headers);
    expect(network.requests).toEqual([urlOf(`${DOC}/meta.json`)]);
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

it("falls back to the network for unreadable files and reports unsaved downloads", async () => {
  const { cache, request, readResponse, storage } = await startWorker();
  const file = `${DOC}/meta.json`;
  const match = cache.match.bind(cache);
  vi.spyOn(cache, "match").mockImplementation(async (key) => {
    if (key === urlOf(file)) {
      throw new Error("storage");
    }
    return await match(key);
  });
  expect(await request(file)).toBe(bodyOf(file));
  const saved = await readResponse(file, { [DOWNLOAD_HEADER]: "1" });
  expect(saved?.headers.get(UNSAVED_HEADER)).toBe("storage");
  vi.spyOn(storage, "open").mockRejectedValue(new Error("storage"));
  expect(JSON.parse(await request(MANIFEST_PATH))).toMatchObject({ version: VERSION });
  expect(await request(file)).toBe(bodyOf(file));
});

it("opens a page over the network when even the shell cache cannot be opened", async () => {
  const { storage, readResponse } = await startWorker();
  vi.spyOn(storage, "open").mockRejectedValue(new Error("storage"));
  const response = await readResponse("algebra/", undefined, true);
  expect(await response?.text()).toBe(bodyOf("algebra/"));
});
