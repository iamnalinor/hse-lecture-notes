/// <reference lib="webworker" />
/** The build inlines only the version in the worker and keeps the manifest separate.
Install stages changed shared files while the current worker serves requests. Activation replaces
them and removes obsolete entries. Known pages use their own prerendered HTML. A newer worker
or an unknown route sends the tab to the network until it adopts the update.
Documents are cached on demand, and background download requests use a lower priority. */
import {
  BACKGROUND_HEADER,
  cacheNames,
  knownPages,
  MANIFEST_PATH,
  type OfflineManifest,
  pageOf,
  stalePaths,
} from "../src/domain/offline.ts";
import { cachedHashes, fetchLabelled, fetchNavigation, labelOf } from "./labelled-response.ts";
import { importLegacyRoot } from "./legacy-cache.ts";
import { checkForUpdate, hasNewerDeploy } from "./update-check.ts";

declare const self: ServiceWorkerGlobalScope;
declare const VERSION: string;

const SCOPE = new URL(self.registration.scope);
const { main: CACHE_NAME, stagePrefix: STAGE_PREFIX } = cacheNames(SCOPE.pathname);
const STAGE = `${STAGE_PREFIX}${VERSION}`;
const SHELL = "shell.html";
/**
Tabs that loaded a page of a newer deploy from the network: their code expects the new data, so
their requests skip this version's cache. Lost when the browser stops the idle worker, by which
time the page has normally switched to the new worker.
*/
const freshClients = new Set<string>();

const urlOf = (path: string): string => new URL(path, SCOPE).href;

type Known = {
  /** Every file of a document → all files of that document. */
  readonly docOf: ReadonlyMap<string, readonly string[]>;
  readonly manifest: OfflineManifest;
  readonly pages: ReadonlySet<string>;
  readonly pathByUrl: ReadonlyMap<string, string>;
};

const index = (manifest: OfflineManifest): Known => ({
  docOf: new Map(manifest.docs.flatMap((doc) => doc.files.map((file) => [file, doc.files]))),
  manifest,
  pages: knownPages(manifest),
  pathByUrl: new Map(Object.keys(manifest.files).map((path) => [urlOf(path), path])),
});

const isBackground = (request: Request): boolean => request.headers.has(BACKGROUND_HEADER);

const readManifest = async (cacheName: string): Promise<OfflineManifest | undefined> => {
  const cache = await caches.open(cacheName);
  const response = await cache.match(urlOf(MANIFEST_PATH));
  const manifest = (await response?.json()) as OfflineManifest | undefined;
  return manifest?.version === VERSION ? manifest : undefined;
};

/**
The manifest of this worker's version, read once from the cache. A page that switches to this worker
quietly (`sw-registration.ts`) sends requests while `activate` has not yet moved the manifest out of
the staging cache: then it is read from there. Not found → not remembered, the next request reads
again (remembering it left the worker unable to save anything until the browser restarted it).
*/
const known: { promise: Promise<Known | undefined> | undefined } = { promise: undefined };
const loadKnown = async (): Promise<Known | undefined> => {
  // `caches.open` would create the staging cache that `activate` already removed.
  const staged = async () => ((await caches.has(STAGE)) ? await readManifest(STAGE) : undefined);
  const manifest = (await readManifest(CACHE_NAME)) ?? (await staged());
  return manifest === undefined ? undefined : index(manifest);
};
const getKnown = async (): Promise<Known | undefined> => {
  known.promise ??= loadKnown();
  const state = await known.promise;
  if (state === undefined) {
    known.promise = undefined;
  }
  return state;
};

const install = async (): Promise<void> => {
  const response = await fetchLabelled(urlOf(MANIFEST_PATH));
  const manifest = (await response.clone().json()) as OfflineManifest;
  if (manifest.version !== VERSION) {
    // The CDN still serves the previous deploy: fail, the browser retries later.
    throw new Error(`manifest ${manifest.version}, worker ${VERSION}`);
  }
  const [main, stage] = await Promise.all([caches.open(CACHE_NAME), caches.open(STAGE)]);
  await importLegacyRoot(main, SCOPE, manifest);
  await stage.put(urlOf(MANIFEST_PATH), response);
  await Promise.all(
    manifest.precache.map(async (path) => {
      const url = urlOf(path);
      if (labelOf(await main.match(url)) !== manifest.files[path]) {
        await stage.put(url, await fetchLabelled(url));
      }
    }),
  );
};

const moveStaged = async (main: Cache): Promise<void> => {
  const stage = await caches.open(STAGE);
  const staged = await stage.keys();
  for (const request of staged) {
    const response = await stage.match(request);
    if (response !== undefined) {
      await main.put(request, response);
    }
  }
};

const activate = async (): Promise<void> => {
  const manifest = await readManifest(STAGE);
  const main = await caches.open(CACHE_NAME);
  if (manifest !== undefined) {
    const { pathByUrl } = index(manifest);
    const stale = stalePaths(manifest, await cachedHashes(main, pathByUrl));
    await Promise.all(stale.map(async (path) => await main.delete(urlOf(path))));
    await moveStaged(main);
  }
  const names = await caches.keys();
  const stages = names.filter((name) => name.startsWith(STAGE_PREFIX));
  await Promise.all(stages.map(async (name) => await caches.delete(name)));
  await self.clients.claim();
};

/** Tells open pages that a document file landed in the cache (the footer counter updates). */
const announce = async (): Promise<void> => {
  const pages = await self.clients.matchAll({ type: "window" });
  for (const page of pages) {
    page.postMessage({ type: "doc-cached" });
  }
};

const wasResponseSaved = async (
  cache: Cache,
  key: string,
  response: Response,
): Promise<boolean> => {
  try {
    await cache.put(key, response.clone());
    return true;
  } catch {
    // A full cache must not prevent reading a successful response.
    return false;
  }
};

type DownloadOptions = { priority?: RequestPriority; navigation?: boolean };
type Download = { readonly isSaved: boolean; readonly response: Response };

/** Downloads in progress by cache key: a page and `completeDoc` ask for the same file at once. */
const downloads = new Map<string, Promise<Download>>();

const download = async (cacheKey: string, expected: string | undefined, options: DownloadOptions) => {
  const cache = await caches.open(CACHE_NAME);
  const response = await fetchLabelled(cacheKey.split("?content=", 1)[0] ?? cacheKey, options);
  // The CDN can already serve another deploy: its content must not land under this manifest's hash.
  const isSaved =
    labelOf(response) === expected && (await wasResponseSaved(cache, cacheKey, response));
  return { isSaved, response };
};

const downloadOnce = async (
  cacheKey: string,
  expected: string | undefined,
  options: DownloadOptions,
): Promise<Download> => {
  const running = downloads.get(cacheKey) ?? download(cacheKey, expected, options);
  downloads.set(cacheKey, running);
  try {
    const { isSaved, response } = await running;
    return { isSaved, response: response.clone() };
  } finally {
    downloads.delete(cacheKey);
  }
};

/** Cache first; a miss is fetched and kept if it is the content the manifest expects. */
const serveKnown = async (
  state: Known,
  path: string,
  options: DownloadOptions,
): Promise<Response> => {
  const key = urlOf(path);
  const expected = state.manifest.files[path];
  const cache = await caches.open(CACHE_NAME);
  // An old in-flight page can only write the entry for its own content hash.
  const cacheKey = options.navigation === true ? `${key}?content=${expected}` : key;
  const cached = await cache.match(cacheKey);
  if (cached !== undefined && labelOf(cached) === expected) {
    return cached;
  }
  try {
    const { isSaved, response } = await downloadOnce(cacheKey, expected, options);
    if (isSaved && state.docOf.has(path)) {
      await announce();
    }
    return response;
  } catch {
    return cached ?? Response.error();
  }
};

const serveFile = async (request: Request, key: string): Promise<Response> => {
  if (key === urlOf(MANIFEST_PATH)) {
    const cache = await caches.open(CACHE_NAME);
    return (await cache.match(key)) ?? (await fetch(request));
  }
  const state = await getKnown();
  const path = state?.pathByUrl.get(key);
  if (state === undefined || path === undefined) {
    return await fetch(request);
  }
  // The page's background download must not compete with what the reader opens.
  return await serveKnown(state, path, { priority: isBackground(request) ? "low" : "auto" });
};

const PARALLEL_DOWNLOADS = 4;

const saveMissingFiles = async (state: Known, files: readonly string[]): Promise<void> => {
  const cache = await caches.open(CACHE_NAME);
  const queue = [...files];
  let hasSaved = false;
  const worker = async (): Promise<void> => {
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      const url = urlOf(file);
      const expected = state.manifest.files[file];
      if (labelOf(await cache.match(url)) === expected) {
        continue;
      }
      try {
        const { isSaved } = await downloadOnce(url, expected, {});
        hasSaved ||= isSaved;
      } catch {
        // Offline or a failed fetch: the document stays partly saved and does not count.
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_DOWNLOADS }, worker));
  if (hasSaved) {
    await announce();
  }
};

/** Documents being completed, by their file list: the page asks for several files of one at once. */
const completing = new Map<readonly string[], Promise<void>>();

/**
Opening a document saves all of it: figures further down the page are fetched too, so a lecture
that was opened once works offline in full.
*/
const completeDoc = async (key: string): Promise<void> => {
  const state = await getKnown();
  const files = state?.docOf.get(state.pathByUrl.get(key) ?? "");
  if (state === undefined || files === undefined) {
    return;
  }
  const running = completing.get(files) ?? saveMissingFiles(state, files);
  completing.set(files, running);
  try {
    await running;
  } finally {
    completing.delete(files);
  }
};

const serveShell = async (request: Request): Promise<Response> => {
  const cache = await caches.open(CACHE_NAME);
  const shell = await cache.match(urlOf(SHELL));
  if (shell !== undefined) {
    return shell;
  }
  try {
    return await fetch(request);
  } catch {
    return Response.error();
  }
};

/**
The page from the network, for a page of a newer deploy (GitHub Pages serves its own copy of the
shell with 200, or a redirect to the address with a slash). Then the tab runs the new code, and the
newer worker is fetched at once. A network 404 already carries the app's not-found document.
Offline or slow requests use the cached shell, whose router handles old addresses.
*/
const serveFromNetwork = async (event: FetchEvent): Promise<Response> => {
  try {
    const response = await fetchNavigation(event.request.url);
    if (response.status === 404) {
      return response;
    }
    if (response.ok || response.type === "opaqueredirect") {
      if (response.ok && event.resultingClientId !== "") {
        freshClients.add(event.resultingClientId);
        event.waitUntil(checkForUpdate());
      }
      return response;
    }
  } catch {
    // Offline or too slow.
  }
  return await serveShell(event.request);
};

const serveKnownPage = async (
  state: NonNullable<Awaited<ReturnType<typeof getKnown>>>,
  page: string,
  request: Request,
): Promise<Response> => {
  const file = page === "" ? "index.html" : `${page}/index.html`;
  if (state.manifest.files[file] !== undefined) {
    const response = await serveKnown(state, file, { navigation: true });
    if (response.ok && labelOf(response) === state.manifest.files[file]) {
      return response;
    }
  }
  return await serveShell(request);
};

/**
Known pages use versioned HTML on demand. The neutral shell can still open a saved document
without its page HTML. Unknown routes and newer deploys try the network first.
*/
const serveNavigation = async (event: FetchEvent): Promise<Response> => {
  const state = await getKnown();
  if (state === undefined) {
    return await serveShell(event.request);
  }
  const page = pageOf(SCOPE.pathname, new URL(event.request.url).pathname);
  const isNewerDeploy = await hasNewerDeploy();
  if (/^ejudge(?:\/|$)/u.test(page)) {
    return isNewerDeploy ? await serveFromNetwork(event) : await serveShell(event.request);
  }
  if (isNewerDeploy || !state.pages.has(page)) {
    return await serveFromNetwork(event);
  }
  return await serveKnownPage(state, page, event.request);
};

/** Network first for a tab on a newer deploy; this version's cache only when offline. */
const serveFresh = async (request: Request, key: string): Promise<Response> => {
  try {
    return await fetch(request, { cache: "no-cache" });
  } catch {
    return await serveFile(request, key);
  }
};

const serveFileAndDoc = (event: FetchEvent, key: string): void => {
  const served = serveFile(event.request, key);
  event.respondWith(served);
  if (isBackground(event.request)) {
    // The background download asks for every file itself, one at a time.
    return;
  }
  const complete = async (): Promise<void> => {
    try {
      await served;
      await completeDoc(key);
    } catch {
      // Offline or a failed fetch: the document stays partly saved and does not count.
    }
  };
  event.waitUntil(complete());
};

const isFreshRequest = (event: FetchEvent): boolean =>
  freshClients.has(event.clientId) && !isBackground(event.request);

self.addEventListener("install", (event) => {
  event.waitUntil(install());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(activate());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const isInScope = url.origin === SCOPE.origin && url.pathname.startsWith(SCOPE.pathname);
  if (
    !isInScope ||
    request.method !== "GET" ||
    url.pathname.endsWith(".pdf") ||
    url.pathname.startsWith("/v1/")
  ) {
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(serveNavigation(event));
    return;
  }
  const key = `${url.origin}${url.pathname}`;
  if (isFreshRequest(event)) {
    event.respondWith(serveFresh(request, key));
    return;
  }
  serveFileAndDoc(event, key);
});

self.addEventListener("message", (event) => {
  const type = (event.data as null | { readonly type?: unknown })?.type;
  if (type === "skip-waiting") {
    void self.skipWaiting();
    return;
  }
  if (type !== "is-fresh") {
    return;
  }
  const source = event.source as Client | null;
  event.ports[0]?.postMessage(source !== null && freshClients.has(source.id));
});
