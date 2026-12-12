import type { ReactNode } from "react";

import { Link, NavLink } from "react-router";

import { LEGAL_CRUMB } from "#web/domain/legal.ts";
import { paths } from "#web/domain/paths.ts";
import { ChatToggleButton } from "#web/shared/chat/panel/toggle-button.tsx";
import { HeaderSearch } from "#web/shared/search/header-search.tsx";

import { BjGlyph, BjMark, BjWordmark, SiteMark } from "./bj-brand.tsx";
import { showContestsIntent } from "./contests-intent.ts";
import { CoursesMenu } from "./courses-menu.tsx";
import { headerSlotRef, useIsHeaderContestOpen } from "./header-slots.ts";
import { MorphSwitch } from "./morph-switch.tsx";
import { ThemeToggle } from "./theme-toggle.tsx";
import { useHeaderMode, useIsHeld } from "./use-header-mode.ts";

const NOTES_ROW =
  "relative mx-auto flex min-h-13 max-w-[1360px] items-center gap-x-1.5 px-3 py-2 sm:min-h-15 sm:gap-x-4 sm:px-8 md:gap-x-6";
const CONTESTS_ROW =
  "relative grid min-h-13 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2 sm:min-h-15 sm:gap-x-4 sm:px-6 @3xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] @5xl:gap-x-6";

const NAV_LINK =
  "hit-44 relative flex min-h-10 min-w-10 items-center justify-center rounded-md text-subhead whitespace-nowrap text-muted no-underline transition-colors hover:text-ink focus-visible:-outline-offset-2 aria-[current=page]:bg-wash aria-[current=page]:font-semibold aria-[current=page]:text-ink @3xl:px-3";

const SiteLink = ({ isCompact }: { readonly isCompact: boolean }) => (
  <Link
    aria-label={isCompact ? "Конспекты ПИ ФКН" : undefined}
    className="hit-44 relative flex shrink-0 items-center gap-2.5 text-subhead font-bold tracking-[0.01em] text-ink no-underline"
    title={isCompact ? "Конспекты ПИ ФКН" : undefined}
    to={paths.home()}
  >
    {/* As tall as the search field and buttons beside it, 40 px (tests/e2e/layout.spec.ts); the tap area is 44 px (`hit-44`).
        In the contests section it is 28 px, the size of the mark that stands next to it. */}
    <SiteMark isCompact={isCompact} />
    {!isCompact && (
      <span
        className="sr-only @min-[68rem]:not-sr-only @min-[68rem]:whitespace-nowrap"
        data-morph="site-name"
      >
        Конспекты ПИ ФКН <span className="font-normal text-faint">2026/27</span>
      </span>
    )}
  </Link>
);

const NotesNav = () => (
  <nav
    aria-label="Разделы"
    className="hidden shrink-0 items-center gap-1 @3xl:flex"
    data-course-nav=""
    data-morph="nav"
  >
    <CoursesMenu />
    <NavLink className={NAV_LINK} title={LEGAL_CRUMB} to={paths.legal()}>
      {LEGAL_CRUMB}
    </NavLink>
    <NavLink
      className={NAV_LINK}
      onFocus={showContestsIntent}
      onPointerEnter={showContestsIntent}
      to={paths.contests()}
    >
      ejudge
    </NavLink>
  </nav>
);

/** On a phone the nav is not in the header: a square button, like the theme's, opens the contests. */
const PhoneContestsLink = () => (
  <Link
    aria-label="ejudge"
    className="hit-44 relative flex size-10 shrink-0 items-center justify-center rounded-lg border border-rule bg-card text-ink no-underline hover:bg-wash @3xl:hidden"
    onFocus={showContestsIntent}
    onTouchStart={showContestsIntent}
    to={paths.contests()}
  >
    <span className="size-[17px]">
      <BjGlyph strokeWidth={3.3} />
    </span>
  </Link>
);

/** The brand of the contests section: a mark and a word, one link to the list, `/` after the ∞ as in a path. */
const BjLink = ({ isContestOpen }: { readonly isContestOpen: boolean }) => (
  <>
    <span aria-hidden="true" className="relative z-0 text-subhead text-faint" data-morph="slash">
      /
    </span>
    <Link
      className="hit-44 relative flex min-h-11 flex-none items-center gap-2 text-[18px] leading-none font-bold tracking-[-0.01em] text-ink no-underline"
      title="Все контесты"
      to={paths.contests()}
    >
      <BjMark />
      <BjWordmark
        className={
          isContestOpen
            ? "sr-only @7xl:not-sr-only @7xl:whitespace-nowrap"
            : "sr-only @min-[22rem]:not-sr-only @min-[22rem]:whitespace-nowrap"
        }
      />
    </Link>
  </>
);

const ThemeSlot = () => (
  <span className="flex shrink-0" data-morph="theme">
    <ThemeToggle />
  </span>
);

const NotesRight = () => (
  <div
    className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2 max-[21rem]:flex-none md:flex-none"
    data-header-right=""
  >
    <div
      className="flex min-w-0 flex-1 items-center justify-end gap-2 max-[21rem]:flex-none md:flex-none"
      data-morph="tools"
    >
      <HeaderSearch />
      <PhoneContestsLink />
      <ChatToggleButton />
    </div>
    <ThemeSlot />
  </div>
);

const ContestsRight = () => (
  <div
    className="flex items-center gap-x-3 justify-self-end @3xl:col-start-3 @3xl:row-start-1 @5xl:gap-x-5"
    data-header-right=""
  >
    <div className="contents" ref={headerSlotRef("deadline")} />
    <div className="flex items-center gap-2">
      <div className="contents" ref={headerSlotRef("account")} />
      <ThemeSlot />
    </div>
  </div>
);

/**
The one header of the site. In the notes it is the site's; in the contests section it has the layout of Better
Judge's own header (the full width, a three-part grid) with the site's ∞ in front of the Better Judge mark. It is not
unmounted between the two: the ∞ and the theme button are the same elements, and `header-morph.ts` moves them.
*/
export const TopBar = ({ children }: { readonly children?: ReactNode }) => {
  const { headerRef, mode } = useHeaderMode();
  const isContests = mode === "contests";
  const isContestOpen = useIsHeaderContestOpen();
  const isRow2Mounted = useIsHeld(isContests, 320);
  return (
    <header
      className="@container border-b border-rule bg-paper"
      data-header-mode={mode}
      data-site-header=""
      ref={headerRef}
    >
      {children}
      {isContests && <div className="contents" ref={headerSlotRef("banner")} />}
      <div className={isContests ? CONTESTS_ROW : NOTES_ROW} data-top-bar-row="">
        <div className="flex min-w-0 items-center gap-2.5" data-header-left="">
          <SiteLink isCompact={isContests} />
          {isContests && (
            <>
              <BjLink isContestOpen={isContestOpen} />
              <div className="contents" ref={headerSlotRef("crumb")} />
            </>
          )}
        </div>
        {isContests ? <div className="contents" ref={headerSlotRef("tabs")} /> : <NotesNav />}
        {isContests ? <ContestsRight /> : <NotesRight />}
      </div>
      {isRow2Mounted && (
        <div
          className="@3xl:hidden"
          data-header-row2=""
          data-open={isContests && isContestOpen ? "true" : "false"}
        >
          <div className="min-h-0 overflow-hidden">
            <div
              className="flex items-center justify-between gap-2 px-4 pb-2 sm:px-6"
              ref={headerSlotRef("row2")}
            />
          </div>
        </div>
      )}
      {import.meta.env.DEV && <MorphSwitch />}
    </header>
  );
};
