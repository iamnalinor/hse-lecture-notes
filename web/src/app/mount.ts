import type { createBrowserRouter } from "react-router";

type AppRouter = Pick<ReturnType<typeof createBrowserRouter>, "state" | "subscribe">;

/** The longest the first paint waits for the entry page's data, ms. */
export const MAX_WAIT_MS = 300;

/**
Calls `mount` once the router has run the loaders of the entry page, so React's first paint is the whole page.
Until then the browser keeps the previous page on screen (paint holding on a reload or a link from the site), and
nothing appears in pieces: the heading first and the rest a moment later, or a skeleton that the restored scroll
position falls on. Slow data waits no longer than `MAX_WAIT_MS`: then the shell with its skeleton comes first
(`ShellFallback`), so the header and its chat button work while the page loads.
*/
export const mountWhenReady = (router: AppRouter, mount: () => void): void => {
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
  const timer = setTimeout(once, MAX_WAIT_MS);
  const unsubscribe = router.subscribe((state) => {
    if (!state.initialized) {
      return;
    }
    unsubscribe();
    clearTimeout(timer);
    once();
  });
};
