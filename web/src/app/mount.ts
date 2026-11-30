import type { createBrowserRouter } from "react-router";

type AppRouter = Pick<ReturnType<typeof createBrowserRouter>, "state" | "subscribe">;

/**
Calls `mount` once the router has run the loaders of the entry page, so React's first paint is the whole page.
Until then the browser keeps the previous page on screen (paint holding on a reload or a link from the site), and
nothing appears in pieces: the heading first and the rest a moment later, or a skeleton that the restored scroll
position falls on.
*/
export const mountWhenReady = (router: AppRouter, mount: () => void): void => {
  if (router.state.initialized) {
    mount();
    return;
  }
  const unsubscribe = router.subscribe((state) => {
    if (!state.initialized) {
      return;
    }

    unsubscribe();
    mount();
  });
};
