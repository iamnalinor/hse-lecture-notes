import type { UnsavedReason } from "../src/domain/offline.ts";

import { fetchLabelled, labelOf } from "./labelled-response.ts";

export type DownloadOptions = {
  navigation?: boolean;
  priority?: RequestPriority;
  /** Name in the response why a file was not kept: the page's download tells the reader. */
  reportUnsaved?: boolean;
};

type Target = {
  readonly cache: Cache | undefined;
  /** The content hash the manifest names; anything else is served but not kept. */
  readonly expected: string | undefined;
  /** The cache key: the file's address, with `?content=<hash>` for a page's own HTML. */
  readonly key: string;
};
type Download = {
  readonly isSaved: boolean;
  readonly response: Response;
  readonly unsavedReason: undefined | UnsavedReason;
};

/** Downloads in progress by cache key: the page and the completion of its document ask for one file at once. */
const downloads = new Map<string, Promise<Download>>();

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

const download = async (
  { cache, expected, key }: Target,
  options: DownloadOptions,
): Promise<Download> => {
  const response = await fetchLabelled(key.split("?content=", 1)[0] ?? key, options);
  // The CDN can already serve another deploy: its content must not land under this manifest's hash.
  if (labelOf(response) !== expected) {
    return { isSaved: false, response, unsavedReason: "changed" };
  }
  const isSaved = cache !== undefined && (await wasResponseSaved(cache, key, response));
  return { isSaved, response, unsavedReason: isSaved ? undefined : "storage" };
};

/** Fetches a file and keeps it if it is the expected content; parallel requests for it share one download. */
export const downloadOnce = async (target: Target, options: DownloadOptions): Promise<Download> => {
  const running = downloads.get(target.key) ?? download(target, options);
  downloads.set(target.key, running);
  try {
    const { isSaved, response, unsavedReason } = await running;
    return { isSaved, response: response.clone(), unsavedReason };
  } finally {
    downloads.delete(target.key);
  }
};
