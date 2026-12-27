import {
  BACKGROUND_HEADER,
  DOWNLOAD_HEADER,
  MANIFEST_PATH,
  type OfflineManifest,
  pageOf,
  stalePaths,
  UNSAVED_HEADER,
} from "../src/domain/offline.ts";
import { CACHE_NAME, SCOPE, SHELL, STAGE, STAGE_PREFIX, urlOf } from "./caches.ts";
import { downloadOnce, type DownloadOptions } from "./downloads.ts";
import { getKnown, index, type Known, readManifest } from "./known.ts";
import { cachedHashes, fetchLabelled, fetchNavigation, labelOf } from "./labelled-response.ts";
import { dropLegacyRoot, importLegacyRoot } from "./legacy-cache.ts";
import { checkForUpdate, hasNewerDeploy } from "./update-check.ts";

declare const self: ServiceWorkerGlobalScope;
declare const VERSION: string;

/**
Tabs that loaded a page of a newer deploy from the network: their code expects the new data, so
their requests skip this version's cache. Lost when the browser stops the idle worker, by which
time the page has normally switched to the new worker.
*/
const freshClients = new Set<string>();

const isBackground = (request: Request): boolean => request.headers.has(BACKGROUND_HEADER);
/** A download of a whole document started by the page, in the background or by the reader. */
const isDownload = (request: Request): boolean => request.headers.has(DOWNLOAD_HEADER);

/** A precached file reaches the stage only as the content the manifest names: the CDN may serve the previous deploy still. */
const stagePrecached = async (
  stage: Cache,
  path: string,
  expected: string | undefined,
): Promise<void> => {
  const url = urlOf(path);
  const response = await fetchLabelled(url);
  if (labelOf(response) !== expected) {
    // Like a manifest of another version below: fail, the browser retries the install later.
    throw new Error(`${url}: not the content of the manifest`);
  }
  await stage.put(url, response);
};

const install = async (): Promise<void> => {
  const response = await fetchLabelled(urlOf(MANIFEST_PATH));
  const manifest = (await response.clone().json()) as OfflineManifest;
  if (manifest.version !== VERSION) {
    // The CDN still serves the previous deploy: fail, the browser retries later.
    throw new Error(`manifest ${manifest.version}, worker ${VERSION}`);
  }
  // A failed attempt leaves nothing for the next one to move.
  await caches.delete(STAGE);
  const [main, stage] = await Promise.all([caches.open(CACHE_NAME), caches.open(STAGE)]);
  await importLegacyRoot(main, SCOPE, manifest);
  await stage.put(urlOf(MANIFEST_PATH), response);
  await Promise.all(
    manifest.precache.map(async (path) => {
      if (labelOf(await main.match(urlOf(path))) !== manifest.files[path]) {
        await stagePrecached(stage, path, manifest.files[path]);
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
    const stale = stalePaths(manifest, await cachedHashes(main, index(manifest).pathByUrl));
    await Promise.all(stale.map(async (path) => await main.delete(urlOf(path))));
    await moveStaged(main);
  }
  const names = await caches.keys();
  const stages = names.filter((name) => name.startsWith(STAGE_PREFIX));
  await Promise.all(stages.map(async (name) => await caches.delete(name)));
  await dropLegacyRoot(SCOPE);
  await self.clients.claim();
};

/** Tells open pages that a document file landed in the cache (the footer counter updates). */
const announce = async (): Promise<void> => {
  const pages = await self.clients.matchAll({ type: "window" });
  for (const page of pages) {
    page.postMessage({ type: "doc-cached" });
  }
};

/** Reads can fail even after the manifest was loaded. Ordinary reads can still use the network. */
const readCached = async (key: string) => {
  try {
    const cache = await caches.open(CACHE_NAME);
    return { cache, response: await cache.match(key) };
  } catch {
    return { cache: undefined, response: undefined };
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
  // An old in-flight page can only write the entry for its own content hash.
  const cacheKey = options.navigation === true ? `${key}?content=${expected}` : key;
  const { cache, response: cached } = await readCached(cacheKey);
  if (cached !== undefined && labelOf(cached) === expected) {
    return cached;
  }
  try {
    const { isSaved, response, unsavedReason } = await downloadOnce(
      { cache, expected, key: cacheKey },
      options,
    );
    if (isSaved && state.docOf.has(path)) {
      await announce();
    }
    // The page's download learns why a file it received was not kept (`api/offline-cache.ts`).
    if (unsavedReason !== undefined && options.reportUnsaved === true) {
      response.headers.set(UNSAVED_HEADER, unsavedReason);
    }
    return response;
  } catch {
    return cached ?? Response.error();
  }
};

const serveFile = async (request: Request, key: string): Promise<Response> => {
  if (key === urlOf(MANIFEST_PATH)) {
    const entry = await readCached(key);
    return entry.response ?? (await fetch(request));
  }
  const state = await getKnown();
  const path = state?.pathByUrl.get(key);
  if (state === undefined || path === undefined) {
    return await fetch(request);
  }
  // The page's background download must not compete with what the reader opens.
  return await serveKnown(state, path, {
    priority: isBackground(request) ? "low" : "auto",
    reportUnsaved: isDownload(request),
  });
};

const PARALLEL_DOWNLOADS = 4;

const saveMissingFiles = async (state: Known, files: readonly string[]): Promise<void> => {
  const cache = await caches.open(CACHE_NAME);
  const queue = [...files];
  const worker = async (): Promise<number> => {
    let saved = 0;
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      const url = urlOf(file);
      const expected = state.manifest.files[file];
      if (labelOf(await cache.match(url)) === expected) {
        continue;
      }
      try {
        const { isSaved } = await downloadOnce({ cache, expected, key: url }, {});
        saved += Number(isSaved);
      } catch {
        // Offline or a failed fetch: the document stays partly saved and does not count.
      }
    }
    return saved;
  };
  const saved = await Promise.all(Array.from({ length: PARALLEL_DOWNLOADS }, worker));
  if (saved.some((count) => count > 0)) {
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
  const entry = await readCached(urlOf(SHELL));
  const shell = entry.response;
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

const serveKnownPage = async (state: Known, page: string, request: Request): Promise<Response> => {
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
  if (isDownload(event.request)) {
    // The page's download asks for every file itself: only opening a document completes it here.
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
