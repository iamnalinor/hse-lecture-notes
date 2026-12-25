import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";

import { isChatConfigured } from "#web/api/chat/http.ts";
import { ContentFrame } from "#web/app/app-shell.tsx";
import { mountWhenReady } from "#web/app/mount.ts";
import { createQueryClient } from "#web/app/query-client.ts";
import { appRoutes } from "#web/app/router.tsx";
import { paths } from "#web/domain/paths.ts";
import { ContestEntrySkeleton } from "#web/features/contests/entry-loading.tsx";
import { ChatShellFrame } from "#web/shared/chat/shell/chat-shell-frame.tsx";
import { NewChatSkeleton } from "#web/shared/chat/shell/chat-skeleton.tsx";
import { TopBar } from "#web/shared/layout/top-bar.tsx";
import { Popover } from "#web/shared/search/search-parts.tsx";
import { SearchSkeleton } from "#web/shared/search/search-skeleton.tsx";

export const entryTemplates = renderToStaticMarkup(
  <>
    {isChatConfigured() && (
      <template id="entry-chat">
        <ChatShellFrame>
          <NewChatSkeleton />
        </ChatShellFrame>
      </template>
    )}
    <template id="entry-search">
      <Popover isOpen>
        <SearchSkeleton />
      </Popover>
    </template>
  </>,
);

const renderContestEntry = (): string => {
  const base = import.meta.env.BASE_URL;
  const path = paths.contests();
  const router = createMemoryRouter(
    [
      {
        element: (
          <div className="flex min-h-screen flex-col bg-paper text-ink" data-judge-catalog-shell="">
            <TopBar />
            <ContentFrame as="div">
              <div className="contents" data-judge-catalog-account="">
                <ContestEntrySkeleton hasAccount />
              </div>
              <div className="contents" data-judge-catalog-guest="">
                <ContestEntrySkeleton hasAccount={false} />
              </div>
            </ContentFrame>
          </div>
        ),
        path,
      },
    ],
    { basename: base, initialEntries: [base + path.slice(1)] },
  );
  try {
    return renderToStaticMarkup(<RouterProvider router={router} />);
  } finally {
    router.dispose();
  }
};

export const contestEntry = renderContestEntry();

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
