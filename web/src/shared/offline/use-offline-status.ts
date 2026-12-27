import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";

import {
  downloadAll,
  DownloadError,
  fetchOfflineManifest,
  isOfflineSupported,
  readCachedHashes,
} from "#web/api/offline-cache.ts";
import { failureDetail } from "#web/domain/failure.ts";
import { countSavedDocs, type OfflineCount } from "#web/domain/offline.ts";

import { whenOnOwnWorker } from "./sw-registration.ts";
import { useBackgroundProgress } from "./use-background-download.ts";

const COUNT_KEY = ["offline-count"] as const;
const RECOUNT_DELAY_MS = 400;

export type DownloadState =
  /** On Wi-Fi the site saves everything by itself (`use-background-download.ts`). */
  | {
      readonly done: number;
      readonly kind: "running";
      readonly source: "background" | "user";
      readonly total: number;
    }
  | { readonly kind: "failed"; readonly message: string }
  | { readonly kind: "idle" }
  | { readonly kind: "paused" };

export type OfflineStatus = {
  /** Saving needs a worker that controls the page (not yet on the very first visit). */
  readonly canDownload: boolean;
  /** `undefined` while unknown or when the site runs without a service worker. */
  readonly count: OfflineCount | undefined;
  /** Why `count` could not be read; `null` when it was, or nobody asked yet. */
  readonly countError: Error | null;
  readonly download: DownloadState;
  readonly startDownload: () => void;
};

const subscribeController = (onChange: () => void): (() => void) => {
  if (!isOfflineSupported()) {
    return () => undefined;
  }
  navigator.serviceWorker.addEventListener("controllerchange", onChange);
  return () => {
    navigator.serviceWorker.removeEventListener("controllerchange", onChange);
  };
};

const useIsControlled = (): boolean =>
  useSyncExternalStore(
    subscribeController,
    () => isOfflineSupported() && navigator.serviceWorker.controller !== null,
    () => false,
  );

/**
The worker announces every document file it stores; recount when it does, at most once per
`RECOUNT_DELAY_MS` (throttled, not debounced: during a download files arrive faster than that,
and the counter must still grow as they do).
*/
const useRecountOnCache = (): void => {
  const client = useQueryClient();
  useEffect(() => {
    if (!isOfflineSupported()) {
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const recount = (): void => {
      timer ??= setTimeout(() => {
        timer = undefined;
        void client.invalidateQueries({ queryKey: COUNT_KEY });
      }, RECOUNT_DELAY_MS);
    };
    navigator.serviceWorker.addEventListener("message", recount);
    navigator.serviceWorker.addEventListener("controllerchange", recount);
    // Messages of the worker are queued until this (assigning `onmessage` would do it implicitly).
    navigator.serviceWorker.startMessages();
    return () => {
      clearTimeout(timer);
      navigator.serviceWorker.removeEventListener("message", recount);
      navigator.serviceWorker.removeEventListener("controllerchange", recount);
    };
  }, [client]);
};

const downloadState = (
  mutation: { readonly error: unknown; readonly isPaused: boolean; readonly status: string },
  progress: { readonly done: number; readonly total: number },
  background: undefined | { readonly done: number; readonly total: number },
): DownloadState => {
  if (mutation.isPaused) {
    return { kind: "paused" };
  }
  if (mutation.status === "pending") {
    return { ...progress, kind: "running", source: "user" };
  }
  if (mutation.status === "error") {
    // A download that received every file but did not save them says so itself.
    const detail =
      mutation.error instanceof DownloadError
        ? mutation.error.message
        : `Не получилось скачать материалы (${failureDetail(mutation.error)})`;
    return { kind: "failed", message: detail };
  }
  return background === undefined
    ? { kind: "idle" }
    : { ...background, kind: "running", source: "background" };
};

/** Saved documents and the «download everything» action. */
export const useOfflineStatus = (): OfflineStatus => {
  const client = useQueryClient();
  const isControlled = useIsControlled();
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  useRecountOnCache();

  const manifestQuery = useQuery({
    networkMode: "always",
    enabled: isOfflineSupported(),
    gcTime: Infinity,
    queryFn: fetchOfflineManifest,
    queryKey: ["offline-manifest"],
    staleTime: Infinity,
    throwOnError: false,
  });
  const manifest = manifestQuery.data;

  const countQuery = useQuery({
    networkMode: "always",
    enabled: manifest !== undefined,
    queryFn: async () =>
      manifest === undefined
        ? undefined
        : countSavedDocs(manifest, await readCachedHashes(manifest)),
    queryKey: [...COUNT_KEY, manifest?.version],
    throwOnError: false,
  });
  const count = countQuery.data;

  const download = useMutation({
    mutationFn: async () => {
      if (manifest === undefined) {
        return;
      }

      await whenOnOwnWorker({ hurry: true });
      await downloadAll(manifest, (done, total) => {
        setProgress({ done, total });
      });
    },
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: COUNT_KEY });
    },
    throwOnError: false,
  });

  const background = useBackgroundProgress({
    // Once a manual download starts, its state drives the indicator for this tab.
    isManual: download.status !== "idle",
    manifest: isControlled ? manifest : undefined,
  });

  return {
    canDownload: isControlled && manifest !== undefined,
    count,
    countError: manifestQuery.error ?? countQuery.error,
    download: downloadState(download, progress, background),
    startDownload: () => {
      download.mutate();
    },
  };
};
