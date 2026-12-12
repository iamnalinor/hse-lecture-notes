import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";

import { registerServiceWorker } from "#web/shared/offline/sw-registration.ts";

import { mountWhenReady } from "./app/mount.ts";
import { createQueryClient } from "./app/query-client.ts";
import { createAppRouter } from "./app/router.tsx";
import { preferEntryAnchor, rememberEntryScroll } from "./app/scroll-restoration.ts";
import { installClassicScrollbarFade } from "./app/scrollbar-fade.ts";
import "./styles/app.css";

const root = document.querySelector<HTMLElement>("#root");
if (root === null) {
  throw new Error("#root is missing in index.html");
}

const showRetry = (container: HTMLElement): void => {
  const notice = document.createElement("p");
  notice.setAttribute("role", "status");
  notice.append("Конспект доступен для чтения. Чтобы включить поиск и другие функции, ");
  const retry = document.createElement("a");
  retry.href = location.href;
  retry.textContent = "обновите страницу";
  notice.append(retry, ".");
  globalThis.dispatchEvent(new Event("reader-failed"));
  container.prepend(notice);
};

const queryClient = createQueryClient();
const removeScrollFade = installClassicScrollbarFade();
if (removeScrollFade !== undefined) {
  import.meta.hot?.dispose(removeScrollFade);
}
preferEntryAnchor();
const router = createAppRouter(queryClient);

const app = (
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>
);
const route = location.pathname.replace(import.meta.env.BASE_URL, "").replace(/\/$/u, "");
const canHydrate = root.dataset["route"] === route;
mountWhenReady(
  router,
  () => {
    if (canHydrate) {
      const failed = queryClient.getQueryCache().findAll({
        predicate: (query) =>
          query.state.status === "error" &&
          query.queryKey[0] !== "curriculum" &&
          (query.queryKey[0] !== "macros" ||
            root.querySelector(".math-display, .math-inline") !== null),
      });
      if (router.state.errors !== null || failed.length > 0) {
        showRetry(root);
        return;
      }
      rememberEntryScroll(router);
      hydrateRoot(root, app);
    } else {
      if (Object.hasOwn(document.documentElement.dataset, "judgeEntry")) {
        root.replaceChildren();
        delete root.dataset["route"];
      }
      createRoot(root).render(app);
    }
  },
  canHydrate,
);

const register = async (): Promise<void> => {
  try {
    await registerServiceWorker();
  } catch {
    // No offline mode (private window, blocked storage): the site works online as before.
  }
};
globalThis.addEventListener("load", () => void register());
