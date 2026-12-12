import { type ComponentType, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigation } from "react-router";

import { LEGAL_CRUMB } from "#web/domain/legal.ts";
import { contestIdOf, isContestPath, paths } from "#web/domain/paths.ts";
import { ChatToggleButton } from "#web/shared/chat/panel/toggle-button.tsx";
import { HeaderSearch } from "#web/shared/search/header-search.tsx";

import { ContestLink } from "./contest-link.tsx";
import { CoursesMenu } from "./courses-menu.tsx";
import { useFlip } from "./morph/use-flip.ts";
import { type HeaderMode, useHeaderMode } from "./morph/use-header-mode.ts";
import { useMorphVariant } from "./morph/variants.ts";
import { ThemeToggle } from "./theme-toggle.tsx";
import { useTopBarSlot } from "./top-bar-slot.ts";

const NAV_LINK =
  "hit-44 relative flex min-h-10 min-w-10 items-center justify-center rounded-md text-subhead whitespace-nowrap text-muted no-underline transition-colors hover:text-ink focus-visible:-outline-offset-2 aria-[current=page]:bg-wash aria-[current=page]:font-semibold aria-[current=page]:text-ink @3xl:px-3";

/** Holds the place of the section's controls until its code arrives, so the header does not jump. */
const SlotPlaceholder = () => (
  <>
    <span aria-hidden="true" className="min-h-10 min-w-36" />
    {contestIdOf(useLocation().pathname) !== undefined && (
      <span aria-hidden="true" className="order-last h-11 w-full @3xl:hidden" />
    )}
  </>
);

/** Where the header should be: a pending navigation into or out of the section moves it at once. */
const useWantedMode = (hasSlot: boolean): HeaderMode => {
  const { pathname } = useLocation();
  const pending = useNavigation().location?.pathname;
  const isContests =
    pending === undefined ? hasSlot || isContestPath(pathname) : isContestPath(pending);
  return isContests ? "contests" : "site";
};

const LogoLink = ({ isContests }: { readonly isContests: boolean }) => (
  <Link
    className="hit-44 relative flex shrink-0 items-center gap-2.5 text-subhead font-bold tracking-[0.01em] text-ink no-underline"
    to={paths.home()}
  >
    {/* As tall as the search field and buttons beside it, 40 px (tests/e2e/layout.spec.ts); the tap area is 44 px (`hit-44`). */}
    <span
      className="flex size-10 shrink-0 items-center justify-center rounded-[22%] bg-brand text-white"
      data-logo-mark=""
    >
      {/* ∞, the glyph of HSE Sans 700 itself (U+221E), 18 of 32 units wide, centred. The same path as
          public/favicon.svg and the link previews (scripts/og-images.ts). */}
      <svg aria-hidden="true" className="size-full" viewBox="0 0 32 32">
        <path
          d="M20.16 21.14Q18.03 21.14 15.99 18.6Q13.97 21.14 11.84 21.14Q9.69 21.14 8.35 19.78Q7 18.42 7 15.99Q7 13.71 8.32 12.28Q9.64 10.86 11.84 10.86Q14.02 10.86 15.99 13.4Q17.96 10.86 20.16 10.86Q22.36 10.86 23.68 12.3Q25 13.73 25 15.99Q25 18.42 23.65 19.78Q22.31 21.14 20.16 21.14ZM20.16 13.86Q19.59 13.86 18.87 14.51Q18.16 15.16 17.72 16.01Q18.21 16.87 18.9 17.5Q19.59 18.14 20.16 18.14Q20.96 18.14 21.5 17.55Q22.05 16.97 22.05 15.99Q22.05 15 21.52 14.43Q20.99 13.86 20.16 13.86ZM11.84 18.14Q12.41 18.14 13.09 17.52Q13.76 16.89 14.25 15.99Q13.79 15.16 13.1 14.51Q12.41 13.86 11.84 13.86Q11.01 13.86 10.48 14.43Q9.95 15 9.95 15.99Q9.95 16.97 10.5 17.55Q11.04 18.14 11.84 18.14Z"
          fill="currentColor"
        />
      </svg>
    </span>
    <span
      className={
        isContests ? "sr-only" : "sr-only @min-[68rem]:not-sr-only @min-[68rem]:whitespace-nowrap"
      }
      data-hm-in=""
      data-hm-out=""
    >
      Конспекты ПИ ФКН <span className="font-normal text-faint">2026/27</span>
    </span>
  </Link>
);

const SiteControls = () => (
  <>
    <nav
      aria-label="Разделы"
      className="hidden shrink-0 items-center gap-1 @3xl:flex"
      data-course-nav=""
      data-hm-in=""
      data-hm-out=""
    >
      <CoursesMenu />
      <NavLink className={NAV_LINK} title={LEGAL_CRUMB} to={paths.legal()}>
        {LEGAL_CRUMB}
      </NavLink>
      <ContestLink className={NAV_LINK}>ejudge</ContestLink>
    </nav>
    <div
      className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2 max-[21rem]:flex-none md:flex-none"
      data-hm-in=""
      data-hm-out=""
    >
      <ContestLink className="hit-44 relative flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-lg border border-rule bg-card text-footnote font-semibold text-ink no-underline hover:bg-wash min-[26rem]:px-2.5 @3xl:hidden">
        <span aria-hidden="true" className="font-mono min-[26rem]:hidden">
          {"</>"}
        </span>
        <span className="sr-only min-[26rem]:not-sr-only">ejudge</span>
      </ContestLink>
      <HeaderSearch />
      <ChatToggleButton />
      <ThemeToggle />
    </div>
  </>
);

export const TopBar = ({ children }: { readonly children?: ReactNode }) => {
  // eslint-disable-next-line @eslint-react/static-components -- the slot is the route's own, stable component
  const slot = useTopBarSlot();
  const [lastSlot, setLastSlot] = useState<ComponentType | undefined>(() => slot);
  if (slot !== undefined && slot !== lastSlot) {
    // A function would be taken for an updater and called.
    setLastSlot(() => slot);
  }
  const Slot = slot ?? lastSlot;
  const variant = useMorphVariant();
  const rootRef = useRef<HTMLElement>(null);
  const { play, remember } = useFlip(rootRef, variant);
  const { mode, phase } = useHeaderMode(useWantedMode(slot !== undefined), variant, remember);
  useLayoutEffect(play, [mode, play]);
  const isContests = mode === "contests";

  return (
    <header
      className="@container border-b border-rule bg-paper"
      data-mode={mode}
      data-morph={variant}
      data-phase={phase}
      data-site-header=""
      ref={rootRef}
    >
      {children}
      <div
        className="relative mx-auto flex min-h-13 max-w-[1360px] items-center gap-x-1.5 px-3 py-2 in-data-[mode=contests]:flex-wrap in-data-[mode=contests]:gap-y-1 sm:min-h-15 sm:gap-x-4 md:gap-x-6"
        data-top-bar-row=""
      >
        <LogoLink isContests={isContests} />
        {isContests ? (
          <div className="contents" data-hm-slot="">
            {/* eslint-disable-next-line @eslint-react/static-components, react-hooks/static-components -- the slot is the route's own, stable component, not one made here */}
            {Slot === undefined ? <SlotPlaceholder /> : <Slot />}
          </div>
        ) : (
          <SiteControls />
        )}
        {isContests && <ThemeToggle />}
      </div>
    </header>
  );
};
