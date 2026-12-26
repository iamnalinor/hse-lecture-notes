import { useQuery } from "@tanstack/react-query";
import { type ReactNode, Suspense, useLayoutEffect, useState } from "react";
import { Outlet, ScrollRestoration, useLocation, useNavigation } from "react-router";

import { catalogQuery } from "#web/api/queries.ts";
import { isContestsPath, isCourseCalculatorPath, isInSection, paths } from "#web/domain/paths.ts";
import { skeletonKind } from "#web/domain/skeleton-kind.ts";
import { CaptchaHost } from "#web/shared/captcha/captcha-host.tsx";
import { BackBar } from "#web/shared/layout/back-bar.tsx";
import { SiteFooter } from "#web/shared/layout/site-footer.tsx";
import { TopBar } from "#web/shared/layout/top-bar.tsx";
import { UpdateBanner } from "#web/shared/offline/update-banner.tsx";
import { useUpdateOnNavigation } from "#web/shared/offline/update-on-navigation.ts";
import { usePageHead } from "#web/shared/ui/canonical-url.ts";
import { PageSkeleton } from "#web/shared/ui/page-skeleton.tsx";

import { ContestLoading } from "./contest-loading.tsx";
import { LazyChat } from "./lazy-chat.tsx";
import { SCROLL_POSITIONS_KEY } from "./scroll-restoration.ts";

const Skeleton = ({ pathname }: { readonly pathname: string }) => {
  const catalog = useQuery(catalogQuery).data;
  return isContestsPath(pathname) ? (
    <ContestLoading pathname={pathname} />
  ) : (
    <PageSkeleton kind={skeletonKind(pathname, catalog?.preps)} />
  );
};

/** Painted if the entry route (its code and data) is not ready within `MAX_WAIT_MS` (`mount.ts`): the header works meanwhile. */
export const ShellFallback = () => {
  const { pathname } = useLocation();
  const isContests = isContestsPath(pathname);
  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      <TopBar />
      {/* As tall as the screen, like `AppShell`'s: the footer stays below the fold instead of where the page will be. */}
      {isContests ? (
        <ContentFrame as="div">
          <Skeleton pathname={pathname} />
        </ContentFrame>
      ) : (
        <main className="min-h-dvh flex-1" data-reader="">
          <Skeleton pathname={pathname} />
        </main>
      )}
      {!isContests && <SiteFooter />}
      <CaptchaHost />
      {/* The header's chat button works meanwhile, so its panel must be here too. When the page mounts, this
    panel unmounts: drafts, the open panel and its thread survive (module stores); sending a question the server has
    not acknowledged yet stops, and it waits in the chat for a repeat (context/debt.md). */}
      <LazyChat />
    </div>
  );
};

/**
True until the first change of screen (`screenOf`). The entry page is React's first paint (`mountWhenReady`), so
fading it in from transparent would blink the whole page once after load; a route change inside the same screen
(another course in the calculator) keeps the mounted page and must not fade it either.
*/
const useIsEntryPage = (screen: string): boolean => {
  const [entry] = useState(screen);
  const [hasLeft, setHasLeft] = useState(false);
  if (!hasLeft && screen !== entry) {
    setHasLeft(true);
  }
  return !hasLeft;
};

export const ContentFrame = ({
  as: Tag,
  children,
}: {
  readonly as: "div" | "main";
  readonly children: ReactNode;
}) => (
  <Tag
    className={`flex-1 outline-none ${Tag === "main" ? "min-h-dvh" : "flex flex-col"}`}
    id="content"
    tabIndex={-1}
  >
    {children}
  </Tag>
);

/**
The skeleton appears the moment a link is clicked: while the route code loads (`navigation`) and,
via a Suspense boundary keyed by the screen, while the page's data loads. Inside the contests and the grades
sections the old screen stays until the next one is ready: no empty page between two screens of one section.
*/
const shouldShowSkeleton = (pending: string | undefined, current: string): pending is string =>
  pending !== undefined &&
  pending !== current &&
  !(isContestsPath(current) && isContestsPath(pending)) &&
  !(isInSection(paths.grades(), current) && isInSection(paths.grades(), pending));

/**
What the Suspense boundary is keyed by: a new key mounts a new page. The calculators of all courses are one screen,
so switching the course changes only the works, and the heading with its picker and focus stays.
*/
const screenOf = (pathname: string): string => {
  if (isContestsPath(pathname)) {
    return "ejudge";
  }
  return isCourseCalculatorPath(pathname) ? paths.calculator() : pathname;
};

export const AppShell = () => {
  const location = useLocation();
  const navigation = useNavigation();
  const pending = navigation.location?.pathname;
  const isContests = isContestsPath(location.pathname);
  // Inside the section the old screen stays until the next one is ready: no empty page between two screens.
  const isSwitching = shouldShowSkeleton(pending, location.pathname);
  const isEntryPage = useIsEntryPage(screenOf(location.pathname));
  const page = isEntryPage ? "entry" : "";
  useLayoutEffect(() => {
    const path = location.pathname.replace(/\/$/u, "");
    if (path !== paths.contests().slice(0, -1) && path !== `${paths.contests()}login`) {
      delete document.documentElement.dataset["judgeCatalog"];
    }
  }, [location.pathname]);
  usePageHead(location.pathname);
  useUpdateOnNavigation();

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      <TopBar>
        <UpdateBanner />
      </TopBar>
      {/* The section's screens bring their own `<main>`; the workspace is as tall as the screen under the header. */}
      <ContentFrame as={isContests ? "div" : "main"}>
        {isSwitching ? (
          <Skeleton pathname={pending} />
        ) : (
          <Suspense
            fallback={<Skeleton pathname={location.pathname} />}
            key={screenOf(location.pathname)}
          >
            <div
              className={isContests ? "flex flex-1 flex-col" : undefined}
              data-page={isContests ? "contest" : page}
            >
              <Outlet />
            </div>
          </Suspense>
        )}
      </ContentFrame>
      {!isContests && (
        <>
          <SiteFooter />
          <BackBar />
        </>
      )}
      <CaptchaHost />
      <LazyChat />
      <ScrollRestoration storageKey={SCROLL_POSITIONS_KEY} />
    </div>
  );
};
