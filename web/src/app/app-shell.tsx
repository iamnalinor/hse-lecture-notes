import { Suspense, useState } from "react";
import { Outlet, ScrollRestoration, useLocation, useNavigation } from "react-router";

import { isDocumentPath } from "#web/domain/paths.ts";
import { BackBar } from "#web/shared/layout/back-bar.tsx";
import { SiteFooter } from "#web/shared/layout/site-footer.tsx";
import { TopBar } from "#web/shared/layout/top-bar.tsx";
import { UpdateBanner } from "#web/shared/offline/update-banner.tsx";
import { useUpdateOnNavigation } from "#web/shared/offline/update-on-navigation.ts";
import { useCanonicalUrl } from "#web/shared/ui/canonical-url.ts";
import { DocSkeleton, PageSkeleton } from "#web/shared/ui/page-skeleton.tsx";

import { LazyChat } from "./lazy-chat.tsx";
import { SCROLL_POSITIONS_KEY } from "./scroll-restoration.ts";

const Skeleton = ({ pathname }: { readonly pathname: string }) =>
  isDocumentPath(pathname) ? <DocSkeleton /> : <PageSkeleton isHome={pathname === "/"} />;

/** Painted if the entry route (its code and data) is not ready within `MAX_WAIT_MS` (`mount.ts`): the header works meanwhile. */
export const ShellFallback = () => (
  <div className="flex min-h-screen flex-col bg-paper text-ink">
    <TopBar />
    {/* As tall as the screen, like `AppShell`'s: the footer stays below the fold instead of where the page will be. */}
    <main className="min-h-dvh flex-1">
      <Skeleton pathname={useLocation().pathname} />
    </main>
    <SiteFooter />
    {/* The header's chat button works meanwhile, so its panel must be here too. When the page mounts, this
    panel unmounts: drafts survive (module store), but an open panel or a running answer does not (context/debt.md). */}
    <LazyChat />
  </div>
);

/**
True until the first route change. The entry page is React's first paint (`mountWhenReady`), so fading it in
from transparent would blink the whole page once after load.
*/
const useIsEntryPage = (pathname: string): boolean => {
  const [entry] = useState(pathname);
  const [hasLeft, setHasLeft] = useState(false);
  if (!hasLeft && pathname !== entry) {
    setHasLeft(true);
  }
  return !hasLeft;
};

/**
The skeleton appears the moment a link is clicked: while the route code loads (`navigation`) and,
via a Suspense boundary keyed by the path, while the page's data loads — the old page never
lingers on screen.
*/
export const AppShell = () => {
  const location = useLocation();
  const navigation = useNavigation();
  const pending = navigation.location?.pathname;
  const isSwitching = pending !== undefined && pending !== location.pathname;
  const isEntryPage = useIsEntryPage(location.pathname);
  useCanonicalUrl(location.pathname);
  useUpdateOnNavigation();

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      <a
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-ink"
        href="#content"
        onClick={(event) => {
          // A plain `#content` would be taken by the router as a path change.
          event.preventDefault();
          const content = document.querySelector<HTMLElement>("#content");
          content?.focus();
          content?.scrollIntoView();
        }}
      >
        К содержимому
      </a>
      <TopBar>
        <UpdateBanner />
      </TopBar>
      <main className="min-h-dvh flex-1 outline-none" id="content" tabIndex={-1}>
        {isSwitching ? (
          <Skeleton pathname={pending} />
        ) : (
          <Suspense fallback={<Skeleton pathname={location.pathname} />} key={location.pathname}>
            <div data-page={isEntryPage ? "entry" : ""}>
              <Outlet />
            </div>
          </Suspense>
        )}
      </main>
      <SiteFooter />
      <BackBar />
      <LazyChat />
      <ScrollRestoration storageKey={SCROLL_POSITIONS_KEY} />
    </div>
  );
};
