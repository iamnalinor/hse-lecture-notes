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

/** Every eJudge screen warms up Monaco and, when background downloads are allowed, both runners. */
export const warmupContestEditor = async ({
  runner,
  preloadMonaco,
  canDownload,
  isHidden,
  signal,
}: EditorWarmup): Promise<void> => {
  const isStopped = (): boolean => signal.aborted || isHidden();
  if (isStopped()) {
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

const scheduleIdle = (task: () => void): (() => void) => {
  if (typeof globalThis.requestIdleCallback === "function") {
    const id = globalThis.requestIdleCallback(task, { timeout: 1500 });
    return () => {
      globalThis.cancelIdleCallback(id);
    };
  }
  const id = globalThis.setTimeout(task, 200);
  return () => {
    globalThis.clearTimeout(id);
  };
};

/** An idle main thread can still be waiting for catalog data. Give those requests a head start,
but don't let a slow endpoint or continuous polling block background downloads indefinitely. */
export const scheduleEditorWarmup = (
  isFetching: () => boolean,
  start: () => void,
): (() => void) => {
  const deadline = Date.now() + 5000;
  const check = () => {
    if (Date.now() < deadline && isFetching()) {
      const timer = globalThis.setTimeout(check, 200);
      cancel = () => {
        globalThis.clearTimeout(timer);
      };
      return;
    }
    start();
  };
  let cancel = scheduleIdle(check);
  return () => {
    cancel();
  };
};
