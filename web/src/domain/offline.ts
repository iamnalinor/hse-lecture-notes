/** Offline manifest shared by the service worker, build script, and page.
Paths are relative to the site base. The cached response's hash must match `files`.
The worker downloads `precache` on install and caches `docs` as needed.
Older manifests omit the gzip `sizes` used for download progress. */

export type OfflineDocKind = "legal" | "notes" | "prep" | "program" | "theory";

export type OfflineDoc = {
  readonly files: readonly string[];
  /** `<course>/<week_id>`, `<course>/theory`, `<course>/program`, `<course>/kr1`. */
  readonly id: string;
  readonly kind: OfflineDocKind;
};

export type OfflineManifest = {
  readonly docs: readonly OfflineDoc[];
  readonly files: Readonly<Record<string, string>>;
  readonly precache: readonly string[];
  readonly sizes?: Readonly<Record<string, number>> | undefined;
  readonly version: string;
};

/** CacheStorage is shared across all workers on an origin, including the Pages previews. */
export const cacheNames = (scopePath: string) => {
  const main = `hse-notes:${encodeURIComponent(scopePath)}`;
  return { main, stagePrefix: `${main}:stage:` };
};
export const HASH_HEADER = "x-content-hash";
export const MANIFEST_PATH = "offline-manifest.json";
/**
Marks a request of the page's background download (`api/offline-cache.ts`): the worker fetches
such a file at low priority and does not fetch the rest of its document at once — the page asks
for every file itself, one at a time.
*/
export const BACKGROUND_HEADER = "x-offline-background";

const HASH_LENGTH = 16;

/** Short SHA-256 of the bytes, hex. Works in Bun, browsers and workers. */
export const contentHash = async (
  bytes: ArrayBuffer | Uint8Array<ArrayBuffer>,
): Promise<string> => {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, HASH_LENGTH);
};

/** Hash stored with each cached file, by path; `undefined` = not cached. */
export type CachedHashes = ReadonlyMap<string, string | undefined>;

const isFresh = (manifest: OfflineManifest, cached: CachedHashes, path: string): boolean => {
  const expected = manifest.files[path];
  return expected !== undefined && cached.get(path) === expected;
};

export const isDocFresh = (
  manifest: OfflineManifest,
  cached: CachedHashes,
  doc: OfflineDoc,
): boolean => doc.files.every((path) => isFresh(manifest, cached, path));

/** Cached paths the manifest no longer vouches for: removed files or changed content. */
export const stalePaths = (manifest: OfflineManifest, cached: CachedHashes): readonly string[] =>
  cached
    .keys()
    .filter((key) => {
      const [path] = key.split("?content=", 1);
      const expected = manifest.files[path ?? ""];
      return (
        expected === undefined ||
        cached.get(key) !== expected ||
        (key !== path && key !== `${path}?content=${expected}`)
      );
    })
    .toArray();

/** Files still to download so that every document works offline. */
export const missingDocFiles = (
  manifest: OfflineManifest,
  cached: CachedHashes,
): readonly string[] =>
  manifest.docs.flatMap((doc) => doc.files).filter((path) => !isFresh(manifest, cached, path));

export type OfflineCount = {
  /** Gzip bytes left to download for every document; `undefined` when the manifest has no sizes. */
  readonly missingBytes: number | undefined;
  readonly saved: number;
  readonly total: number;
};

/** Older manifests fall back to counting files for download progress. */
export const fileWeight = (manifest: OfflineManifest, path: string): number =>
  manifest.sizes === undefined ? 1 : (manifest.sizes[path] ?? 0);

const missingBytes = (manifest: OfflineManifest, cached: CachedHashes): number | undefined => {
  const { sizes } = manifest;
  return sizes === undefined
    ? undefined
    : missingDocFiles(manifest, cached).reduce((sum, path) => sum + (sizes[path] ?? 0), 0);
};

/** Documents that are saved with their current content. */
export const countSavedDocs = (manifest: OfflineManifest, cached: CachedHashes): OfflineCount => ({
  missingBytes: missingBytes(manifest, cached),
  saved: manifest.docs.filter((doc) => isDocFresh(manifest, cached, doc)).length,
  total: manifest.docs.length,
});

/**
Pages the app of this manifest can show, as paths under the site base without slashes at the ends:
the home page (`""`), every course and every document. A navigation elsewhere is a page of a newer
deploy (or a 404): the worker asks the network first instead of serving its cached shell.
*/
export const knownPages = (manifest: OfflineManifest): ReadonlySet<string> =>
  new Set([
    "",
    "index.html",
    ...manifest.docs.map((doc) => doc.id.split("/", 1)[0] ?? ""),
    ...manifest.docs.map((doc) => doc.id),
  ]);

/** `/base/algebra/theory/` under the scope `/base/` → `algebra/theory`. */
export const pageOf = (scopePath: string, pathname: string): string =>
  pathname
    .slice(scopePath.length)
    .split("/")
    .filter((part) => part !== "")
    .join("/");

/**
Files of the contests section that keep their name across deploys and name versioned parts (the runner's
manifests and sandbox page). A stale copy would point at parts a newer deploy no longer serves, so they are
always revalidated; everything else of Better Judge is named by its hash.
*/
export const isRunnerEntry = (scopePath: string, pathname: string): boolean =>
  /^bj\/runner\/(?:native\.json|python\.json|sandbox\.html)$/u.test(
    pathname.slice(scopePath.length),
  );

/** Chunks of Better Judge and its editor (`chunkFileNames` in `vite.config.ts`). */
export const BETTER_JUDGE_CHUNKS = "assets/bj/";

const SHARED_DATA = new Set([
  "data/courses.json",
  "data/curriculum.json",
  "data/index.json",
  "data/katex-macros.json",
  "data/page-seo.json",
]);
// Browsers that run service workers all take woff2: the woff/ttf fallbacks of KaTeX are not precached.
const PRECACHED_ASSET = /^assets\/.+\.(?:css|js|woff2)$/u;

/**
Files the worker downloads at install: the shell and the shared data. Better Judge's chunks are not among them: a
reader of the notes may never open the contests. They stay in the manifest, so the worker keeps a chunk after its
first use only if it is the one this version expects.
*/
export const isPrecached = (file: string): boolean =>
  file === "index.html" ||
  file === "shell.html" ||
  file === "favicon.svg" ||
  SHARED_DATA.has(file) ||
  (PRECACHED_ASSET.test(file) && !file.startsWith(BETTER_JUDGE_CHUNKS));
