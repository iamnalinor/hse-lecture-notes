import {
  BACKGROUND_HEADER,
  type CachedHashes,
  cacheNames,
  DOWNLOAD_HEADER,
  fileWeight,
  HASH_HEADER,
  MANIFEST_PATH,
  missingDocFiles,
  type OfflineManifest,
  UNSAVED_HEADER,
  unsavedMessage,
  type UnsavedReason,
  unsavedReasonOf,
} from "#web/domain/offline.ts";
import { OfflineManifestSchema } from "#web/domain/schemas.ts";

/** What the service worker caches; see `sw/service-worker.ts`. */
const BASE = import.meta.env.BASE_URL;
const PARALLEL_DOWNLOADS = 4;

const urlOf = (path: string): string => `${BASE}${path}`;

export const isOfflineSupported = (): boolean =>
  import.meta.env.PROD && "serviceWorker" in navigator && "caches" in globalThis;

/** `undefined` when the site was built without the worker (dev server). */
export const fetchOfflineManifest = async (): Promise<OfflineManifest | undefined> => {
  const response = await fetch(urlOf(MANIFEST_PATH));
  if (!response.ok && import.meta.env.PROD) {
    throw new Error(`HTTP ${String(response.status)}`);
  }
  return response.ok ? OfflineManifestSchema.parse(await response.json()) : undefined;
};

/** Hash of every cached document file, by path. */
export const readCachedHashes = async (manifest: OfflineManifest): Promise<CachedHashes> => {
  const cache = await caches.open(cacheNames(BASE).main);
  const paths = manifest.docs.flatMap((doc) => doc.files);
  const hashes = await Promise.all(
    paths.map(async (path) => {
      const response = await cache.match(urlOf(path));
      return response?.headers.get(HASH_HEADER);
    }),
  );
  return new Map(paths.map((path, index) => [path, hashes[index] ?? undefined]));
};

/**
Background mode: one file at a time at low network priority, each only after `waitTurn` (the page
is idle and loads nothing of its own); `signal` stops it between files or mid-request.
*/
export type BackgroundOptions = {
  readonly signal: AbortSignal;
  readonly waitTurn: () => Promise<void>;
};

/** Downloads one file through the worker; tells why the worker did not keep it, when it did not. */
const fetchFile = async (
  path: string,
  signal: AbortSignal,
  background: BackgroundOptions | undefined,
): Promise<undefined | UnsavedReason> => {
  await background?.waitTurn();
  signal.throwIfAborted();
  const response = await fetch(
    urlOf(path),
    background === undefined
      ? { headers: { [DOWNLOAD_HEADER]: "1" }, signal }
      : { headers: { [BACKGROUND_HEADER]: "1", [DOWNLOAD_HEADER]: "1" }, priority: "low", signal },
  );
  if (!response.ok) {
    throw new Error(`Failed to download ${path}: HTTP ${String(response.status)}`);
  }
  await response.arrayBuffer();
  signal.throwIfAborted();
  return unsavedReasonOf(response.headers.get(UNSAVED_HEADER));
};

/** Files were received, but not all of them are in the cache: the download did not save the document. */
export class DownloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DownloadError";
  }
}

/**
Downloads every document that is missing or outdated. The requests go through the service worker,
which stores them; without a controlling worker nothing would be saved, so the caller checks first.
Progress is in bytes (gzip, `fileWeight`), so it grows evenly whatever the files' sizes.
The first failed file stops the parallel downloads in the same tick: nothing is requested or reported after it.
A received file is not always kept (no room in the storage, another deploy on the CDN): what is saved is
read back before the download counts as done.
*/
export const downloadAll = async (
  manifest: OfflineManifest,
  onProgress: (done: number, total: number) => void,
  background?: BackgroundOptions,
): Promise<void> => {
  const queue = [...missingDocFiles(manifest, await readCachedHashes(manifest))];
  const total = queue.reduce((sum, path) => sum + fileWeight(manifest, path), 0);
  let done = 0;
  const failure = new AbortController();
  // The background mode has one worker, so only its caller can stop it.
  const signal = background?.signal ?? failure.signal;
  const unsaved = new Set<UnsavedReason>();
  const worker = async (): Promise<void> => {
    for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
      try {
        const reason = await fetchFile(path, signal, background);
        if (reason !== undefined) {
          unsaved.add(reason);
        }
        done += fileWeight(manifest, path);
        onProgress(done, total);
      } catch (error) {
        // Before another worker that finished its file reports it and asks for the next one.
        failure.abort(error);
        throw error;
      }
    }
  };
  onProgress(0, total);
  const workers = background === undefined ? PARALLEL_DOWNLOADS : 1;
  await Promise.all(Array.from({ length: workers }, worker));
  if (missingDocFiles(manifest, await readCachedHashes(manifest)).length > 0) {
    throw new DownloadError(unsavedMessage(unsaved));
  }
};
