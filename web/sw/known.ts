import { knownPages, MANIFEST_PATH, type OfflineManifest } from "../src/domain/offline.ts";
import { CACHE_NAME, STAGE, urlOf } from "./caches.ts";

declare const VERSION: string;

export type Known = {
  /** Every file of a document → all files of that document. */
  readonly docOf: ReadonlyMap<string, readonly string[]>;
  readonly manifest: OfflineManifest;
  readonly pages: ReadonlySet<string>;
  readonly pathByUrl: ReadonlyMap<string, string>;
};

export const index = (manifest: OfflineManifest): Known => ({
  docOf: new Map(manifest.docs.flatMap((doc) => doc.files.map((file) => [file, doc.files]))),
  manifest,
  pages: knownPages(manifest),
  pathByUrl: new Map(Object.keys(manifest.files).map((path) => [urlOf(path), path])),
});

export const readManifest = async (cacheName: string): Promise<OfflineManifest | undefined> => {
  const cache = await caches.open(cacheName);
  const response = await cache.match(urlOf(MANIFEST_PATH));
  const manifest = (await response?.json()) as OfflineManifest | undefined;
  return manifest?.version === VERSION ? manifest : undefined;
};

/**
The manifest of this worker's version, read once from the cache. A page that switches to this worker
quietly (`sw-registration.ts`) sends requests while `activate` has not yet moved the manifest out of
the staging cache: then it is read from there.
*/
const known: { promise: Promise<Known | undefined> | undefined } = { promise: undefined };
const loadKnown = async (): Promise<Known | undefined> => {
  // `caches.open` would create the staging cache that `activate` already removed.
  const staged = async () => ((await caches.has(STAGE)) ? await readManifest(STAGE) : undefined);
  const manifest = (await readManifest(CACHE_NAME)) ?? (await staged());
  return manifest === undefined ? undefined : index(manifest);
};
/**
`undefined` while there is no manifest to serve from, or when the cache could not be read: the request
then goes to the network. Neither is remembered, so the next request reads again: a read that failed
must not fail every request until the browser restarts the worker.
*/
export const getKnown = async (): Promise<Known | undefined> => {
  const pending = (known.promise ??= loadKnown());
  try {
    const state = await pending;
    if (state === undefined && known.promise === pending) {
      known.promise = undefined;
    }
    return state;
  } catch {
    if (known.promise === pending) {
      known.promise = undefined;
    }
    return undefined;
  }
};
