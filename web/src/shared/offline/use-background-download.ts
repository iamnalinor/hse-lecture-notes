import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import type { OfflineManifest } from "#web/domain/offline.ts";

import { downloadAll } from "#web/api/offline-cache.ts";
import { isDesktopDevice } from "#web/domain/connection.ts";

import {
  currentConnection,
  scheduleBackgroundDownload,
  waitTurn,
  whenPageSettled,
} from "./background-download.ts";
import { whenOnOwnWorker } from "./sw-registration.ts";

/** Manifest versions whose background download finished or failed in this tab: never again. */
const finishedVersions = new Set<string>();

type Options = {
  /** A manual download takes precedence over the background download. */
  readonly isManual: boolean;
  /** `undefined` until known, or when the page has no controlling worker to store the files. */
  readonly manifest: OfflineManifest | undefined;
};

type Progress = { readonly done: number; readonly total: number };

/** Saves every document on Wi-Fi or Ethernet and reports progress while downloading. */
export const useBackgroundProgress = ({ isManual, manifest }: Options): Progress | undefined => {
  const client = useQueryClient();
  const [progress, setProgress] = useState<Progress>();
  useEffect(() => {
    if (manifest === undefined || isManual || finishedVersions.has(manifest.version)) {
      return;
    }
    const stop = scheduleBackgroundDownload({
      connection: currentConnection(),
      isDesktop: isDesktopDevice(),
      onPhase: (phase) => {
        setProgress(phase === "running" ? { done: 0, total: 0 } : undefined);
        if (phase === "done" || phase === "failed") {
          finishedVersions.add(manifest.version);
        }
      },
      run: async (signal) => {
        await whenOnOwnWorker({ hurry: false });
        signal.throwIfAborted();
        await downloadAll(
          manifest,
          (done, total) => {
            setProgress({ done, total });
          },
          {
            signal,
            waitTurn: async () => {
              await waitTurn(() => client.isFetching() > 0);
            },
          },
        );
      },
      whenSettled: whenPageSettled,
    });
    return () => {
      stop();
      setProgress(undefined);
    };
  }, [client, isManual, manifest]);
  return progress;
};
