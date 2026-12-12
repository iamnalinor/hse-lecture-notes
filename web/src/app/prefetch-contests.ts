const state: { started: Promise<void> | undefined } = { started: undefined };

const prefetch = async (): Promise<void> => {
  try {
    const { prefetchContests } = await import("#web/features/contests/prefetch.ts");
    await prefetchContests();
  } catch {
    // Offline or a failed download: the next sign of intent, or the navigation itself, tries again.
    state.started = undefined;
  }
};

/** Starts fetching the contests section once; a lecture page never calls this unless the reader reaches for it. */
export const prefetchContestsOnIntent = (): void => {
  state.started ??= prefetch();
};
