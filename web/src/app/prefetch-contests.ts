/**
A reader who points at the way into the contests gets the section's code and the editor before the click.
Once: the first hover, focus or touch starts it, the next ones find it loaded (a failed load may be tried again).
*/
const state: { started: boolean } = { started: false };

export const prefetchContests = (): void => {
  if (state.started) {
    return;
  }
  state.started = true;
  const load = async (): Promise<void> => {
    try {
      const [{ preloadMonaco }] = await Promise.all([
        import("@iamnalinor/better-judge/ui/monaco-preload"),
        import("#web/features/contests/layout.tsx"),
        import("#web/features/contests/screens.tsx"),
      ]);
      preloadMonaco();
    } catch {
      state.started = false;
    }
  };
  void load();
};
