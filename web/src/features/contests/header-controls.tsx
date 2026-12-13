import {
  AccountMenu,
  ConnectionBanner,
  contestHref,
  ContestNavTabs,
  ContestProgressBadge,
  useContestApp,
  useContestStatusQuery,
} from "@iamnalinor/better-judge/ui";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

import { HeaderItem } from "#web/shared/layout/header-item.tsx";
import {
  type HeaderSlotName,
  setHeaderContestOpen,
  useHeaderSlot,
} from "#web/shared/layout/header-slots.ts";

import { contestRouter, type getContestRuntime } from "./app.ts";

const Into = ({
  children,
  slot,
}: {
  readonly children: ReactNode;
  readonly slot: HeaderSlotName;
}) => {
  const element = useHeaderSlot(slot);
  return element === null ? null : createPortal(children, element);
};

const TABS_PHONE =
  "shrink-0 sm:-ml-3 max-sm:w-full max-sm:[&>a]:min-h-11 max-sm:[&>a]:flex-1 max-sm:[&>a]:px-0 max-sm:[&>.bj-nav-pill]:inset-y-1";
const TABS_WIDE = "@3xl:col-start-2 @3xl:row-start-1";

/** The contest's id, the way every screen of the section has it in the path: `/ejudge/<id>/…`. */
export const contestIdOf = (pathname: string): string | undefined => {
  const first = pathname.split("/").filter((part) => part !== "")[1];
  return first === undefined || first === "login" ? undefined : first;
};

const Crumb = ({ contestId, title }: { readonly contestId: string; readonly title: string }) => {
  const Link = contestRouter.Link;
  const textBoxRef = useRef<HTMLSpanElement>(null);
  const titleTextRef = useRef<HTMLSpanElement>(null);
  const fullName = `${contestId} · ${title}`;
  useLayoutEffect(() => {
    const box = textBoxRef.current;
    const text = titleTextRef.current;
    if (box === null || text === null) {
      return;
    }
    const measure = () => {
      box.toggleAttribute("data-overflowing", text.scrollWidth > box.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(text);
    return () => {
      observer.disconnect();
    };
  }, []);
  return (
    <HeaderItem className="flex min-w-0 items-center gap-3 pl-0.5" name="crumb">
      <span aria-hidden="true" className="hidden text-subhead text-faint @5xl:inline">
        /
      </span>
      <span className="flex min-w-0 items-baseline gap-2 text-subhead">
        <Link
          aria-label={fullName}
          className="min-w-0 rounded-md font-semibold text-ink transition-opacity hover:opacity-75"
          title={fullName}
          to={contestHref.problem(contestRouter.basePath, contestId)}
        >
          <span
            className="block overflow-hidden data-overflowing:mask-[linear-gradient(to_right,black,black_calc(100%-1.25rem),transparent)]"
            ref={textBoxRef}
          >
            <span className="inline-block whitespace-nowrap" ref={titleTextRef}>
              <span className="max-md:hidden">{contestId} · </span>
              {title}
            </span>
          </span>
        </Link>
        <ContestProgressBadge contestId={contestId} />
      </span>
    </HeaderItem>
  );
};

/**
The section's controls for the site's header: they are drawn into its places (a portal) from here, under the
section's one provider. The connection notice opens under the header's bar, as in Better Judge's own header.
*/
export const HeaderControls = ({
  contestId,
  hasAccount,
  loadTitle,
}: {
  readonly contestId: string | undefined;
  readonly hasAccount: boolean;
  readonly loadTitle: ReturnType<typeof getContestRuntime>["loadTitle"];
}) => {
  const app = useContestApp();
  const status = useContestStatusQuery(
    contestId === undefined ? undefined : { contestId, instance: app.instance },
  ).data;
  const isContestOpen = contestId !== undefined && status !== undefined;
  const title = useQuery({
    enabled: isContestOpen,
    queryKey: ["hse-contest-title", app.instance.origin, contestId],
    queryFn: ({ signal }) =>
      loadTitle({ instance: app.instance, contestId: contestId ?? "" }, signal),
    refetchOnWindowFocus: false,
  }).data;
  useLayoutEffect(() => {
    setHeaderContestOpen(isContestOpen);
    return () => {
      setHeaderContestOpen(false);
    };
  }, [isContestOpen]);
  const idProps = contestId === undefined ? {} : { contestId };
  return (
    <>
      <Into slot="banner">
        <ConnectionBanner />
      </Into>
      {isContestOpen && (
        <>
          <Into slot="crumb">
            <Crumb contestId={contestId} title={title ?? status.title} />
          </Into>
          <Into slot="tabs">
            <HeaderItem className="hidden @3xl:flex" name="tabs">
              <ContestNavTabs className={TABS_WIDE} {...idProps} />
            </HeaderItem>
          </Into>
          <Into slot="row2">
            <ContestNavTabs className={TABS_PHONE} {...idProps} />
          </Into>
        </>
      )}
      {hasAccount && (
        <Into slot="account">
          <HeaderItem className="flex" name="account">
            <AccountMenu {...idProps} />
          </HeaderItem>
        </Into>
      )}
    </>
  );
};
