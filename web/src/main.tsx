import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";

import { curriculumQuery } from "#web/api/queries.ts";
import { READER_WITHOUT_SCRIPT } from "#web/shared/offline/banner-content.ts";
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

const base = import.meta.env.BASE_URL;
const path = location.pathname.startsWith(base)
  ? location.pathname.slice(base.length)
  : location.pathname;
const canHydrate = root.dataset["route"] === path.replace(/\/$/u, "");
if (!canHydrate && Object.hasOwn(root.dataset, "route")) {
  root.replaceChildren();
  delete root.dataset["route"];
}

const showRetry = (container: HTMLElement): void => {
  const notice = document.createElement("p");
  notice.setAttribute("role", "status");
  notice.dataset["readerRetry"] = "";
  // The resource panel above already offers a reload: one way out is enough.
  if (document.querySelector("[data-resource-notice]") === null) {
    notice.append("Конспект доступен для чтения. Чтобы включить поиск и другие функции, ");
    const retry = document.createElement("a");
    retry.href = location.href;
    retry.textContent = "обновите страницу";
    notice.append(retry, ".");
  } else {
    notice.append(READER_WITHOUT_SCRIPT);
  }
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
      if (queryClient.getQueryState(curriculumQuery.queryKey)?.status === "error") {
        // The page does without the optional study plan, but its HTML was made with it: nothing to hydrate.
        createRoot(root).render(app);
        return;
      }
      hydrateRoot(root, app);
    } else {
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
