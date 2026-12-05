import type { createBrowserRouter } from "react-router";

type AppRouter = Pick<ReturnType<typeof createBrowserRouter>, "state" | "subscribe">;

/** The longest the first paint waits for the entry page's data, ms. */
export const MAX_WAIT_MS = 300;

/**
Prerendered pages keep their readable HTML until both the initial route and its data are ready.
An empty shell can show the skeleton after MAX_WAIT_MS while its loaders finish.
*/
export const mountWhenReady = (
  router: AppRouter,
  mount: () => void,
  hasServerContent = false,
): void => {
  if (router.state.initialized) {
    mount();
    return;
  }
  let isMounted = false;
  const once = (): void => {
    if (isMounted) {
      return;
    }

    isMounted = true;
    mount();
  };
  const timer = hasServerContent ? undefined : setTimeout(once, MAX_WAIT_MS);
  const unsubscribe = router.subscribe((state) => {
    if (!state.initialized) {
      return;
    }
    unsubscribe();
    clearTimeout(timer);
    once();
  });
};
