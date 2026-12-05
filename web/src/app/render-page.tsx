import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";

import { isChatConfigured } from "#web/api/chat/http.ts";
import { mountWhenReady } from "#web/app/mount.ts";
import { createQueryClient } from "#web/app/query-client.ts";
import { appRoutes } from "#web/app/router.tsx";
import { ChatShellFrame } from "#web/shared/chat/shell/chat-shell-frame.tsx";
import { Popover } from "#web/shared/search/search-parts.tsx";
import { SearchSkeleton } from "#web/shared/search/search-skeleton.tsx";

export const entryTemplates = renderToStaticMarkup(
  <>
    {isChatConfigured() && (
      <template id="entry-chat">
        <ChatShellFrame />
      </template>
    )}
    <template id="entry-search">
      <Popover isOpen>
        <SearchSkeleton />
      </Popover>
    </template>
  </>,
);

/** Render the same initialized route tree the browser will hydrate. */
export const renderPage = async (route: string): Promise<string> => {
  const client = createQueryClient();
  const base = import.meta.env.BASE_URL;
  const router = createMemoryRouter(appRoutes(client), {
    basename: base,
    initialEntries: [base + (route === "" ? "" : `${route}/`)],
  });
  try {
    await new Promise<void>((resolve) => {
      mountWhenReady(router, resolve, true);
    });
    if (router.state.errors !== null) {
      throw new Error(`Could not load ${route}`, { cause: router.state.errors });
    }
    const html = renderToString(
      <StrictMode>
        <QueryClientProvider client={client}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </StrictMode>,
    );
    // All route loaders have finished. A suspended or errored boundary would publish a skeleton.
    if (/<!--\$[!?]-->/u.test(html)) {
      throw new Error(`Incomplete server render for /${route}`);
    }
    return html;
  } finally {
    router.dispose();
    client.clear();
  }
};
