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
Starts loading the editor on any screen of the section, the login included, on any connection: entering
eJudge is the intent to solve. The local runners start where the network is otherwise idle (the login
screen, while the reader types, and a problem screen, while its statement loads) and only where background
downloads are allowed: the toolchains are tens of megabytes and competed with the catalog's own requests.
A run started before the preload finishes loads on demand.
*/
export const warmupContestEditor = async (
  shouldLoadRunners: boolean,
  { runner, preloadMonaco, canDownload, isHidden, signal }: EditorWarmup,
): Promise<void> => {
  const isStopped = (): boolean => signal.aborted || isHidden();
  if (isStopped()) {
    return;
  }
  preloadMonaco();
  if (!shouldLoadRunners) {
    return;
  }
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
