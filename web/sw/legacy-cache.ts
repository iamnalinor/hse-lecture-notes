import { HASH_HEADER, MANIFEST_PATH, type OfflineManifest } from "../src/domain/offline.ts";

/** The cache of the workers that served every scope from one storage; the root site's is tens of megabytes. */
export const LEGACY_CACHE = "hse-notes";

/** Preserve the root site's downloads from it on the first scoped install; `activate` of the root scope then deletes it. */
export const importLegacyRoot = async (
  main: Cache,
  scope: URL,
  manifest: OfflineManifest,
): Promise<void> => {
  if (
    scope.pathname !== "/" ||
    (await main.match(new URL(MANIFEST_PATH, scope))) !== undefined ||
    !(await caches.has(LEGACY_CACHE))
  ) {
    return;
  }
  const legacy = await caches.open(LEGACY_CACHE);
  const expectedByUrl = new Map(
    Object.entries(manifest.files).map(([path, hash]) => [new URL(path, scope).href, hash]),
  );
  const requests = await legacy.keys();
  for (const request of requests) {
    const expected = expectedByUrl.get(request.url);
    if (expected === undefined) {
      continue;
    }
    const response = await legacy.match(request);
    if (response?.headers.get(HASH_HEADER) === expected) {
      await main.put(request, response);
    }
  }
};

/** Delete the legacy cache once its entries are imported: a tab of the old worker is claimed right after. */
export const dropLegacyRoot = async (scope: URL): Promise<void> => {
  if (scope.pathname === "/") {
    await caches.delete(LEGACY_CACHE);
  }
};
