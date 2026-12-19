type RunnerFamily = "cpp" | "python";

export type EditorWarmup = {
  readonly runner: {
    readonly preload: (family: RunnerFamily, signal?: AbortSignal) => Promise<void>;
  };
  readonly preloadMonaco: () => void;
  /** Background downloads are allowed: unmetered connection, no data saver. */
  readonly canDownload: () => boolean;
  readonly isHidden: () => boolean;
  readonly signal: AbortSignal;
};

/**
Starts loading the editor and the local runners once a problem screen opens, while its statement loads.
The catalog, the run lists and the standings never load them: the toolchains are tens of megabytes and
competed with the catalog's own requests. A run started before the preload finishes loads on demand.
*/
export const warmupProblemEditor = async (
  isProblemScreen: boolean,
  { runner, preloadMonaco, canDownload, isHidden, signal }: EditorWarmup,
): Promise<void> => {
  const isStopped = (): boolean => signal.aborted || isHidden();
  if (!isProblemScreen || isStopped()) {
    return;
  }
  preloadMonaco();
  for (const family of ["cpp", "python"] as const) {
    // The connection can turn metered while the first toolchain downloads.
    if (isStopped() || !canDownload()) {
      return;
    }
    try {
      await runner.preload(family, signal);
    } catch {
      // Background preload is best-effort; on-demand run will report any real failure.
    }
  }
};
