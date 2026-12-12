import {
  AccountMenu,
  ConnectionBanner,
  contestHref,
  ContestNavTabs,
  ContestProgressBadge,
  DeadlineBadge,
  preloadMonaco,
  useContestApp,
  useContestStatusQuery,
} from "@iamnalinor/better-judge/ui";
import { type ReactNode, useEffect } from "react";
import { createPortal } from "react-dom";

import { HeaderItem } from "#web/shared/layout/header-item.tsx";
import {
  type HeaderSlotName,
  setHeaderContestOpen,
  useHeaderSlot,
} from "#web/shared/layout/header-slots.ts";

import { contestRouter } from "./app.ts";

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

const TABS_PHONE = "-ml-2 shrink-0 sm:-ml-3 max-sm:[&_a]:px-1.5 max-[360px]:[&_a]:px-1";
const TABS_WIDE = "@3xl:col-start-2 @3xl:row-start-1";

/** The contest's id, the way every screen of the section has it in the path: `/ejudge/<id>/…`. */
export const contestIdOf = (pathname: string): string | undefined => {
  const first = pathname.split("/").filter((part) => part !== "")[1];
  return first === undefined || first === "login" ? undefined : first;
};

type Status = NonNullable<ReturnType<typeof useContestStatusQuery>["data"]>;

const Crumb = ({ contestId, status }: { readonly contestId: string; readonly status: Status }) => {
  const Link = contestRouter.Link;
  const first = status.problems[0];
  return (
    <HeaderItem className="flex min-w-0 items-center gap-2.5" name="crumb">
      <span aria-hidden="true" className="hidden text-subhead text-faint @5xl:inline">
        /
      </span>
      <span className="flex min-w-0 items-baseline gap-2 text-subhead">
        <Link
          className="flex min-w-0 items-baseline gap-2 rounded-md transition-opacity hover:opacity-75"
          onFocus={preloadMonaco}
          onMouseEnter={preloadMonaco}
          title={first === undefined ? status.title : `К задаче ${first.shortName}. ${first.title}`}
          to={
            first === undefined
              ? contestHref.runs(contestRouter.basePath, contestId)
              : contestHref.problem(contestRouter.basePath, contestId, first.id)
          }
        >
          <span className="hidden font-semibold text-muted @5xl:inline">{contestId}</span>
          <span className="truncate text-ink">{status.title}</span>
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
}: {
  readonly contestId: string | undefined;
  readonly hasAccount: boolean;
}) => {
  const app = useContestApp();
  const status = useContestStatusQuery(
    contestId === undefined ? undefined : { contestId, instance: app.instance },
  ).data;
  const isContestOpen = contestId !== undefined && status !== undefined;
  useEffect(() => {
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
            <Crumb contestId={contestId} status={status} />
          </Into>
          <Into slot="tabs">
            <HeaderItem className="hidden @3xl:flex" name="tabs">
              <ContestNavTabs className={TABS_WIDE} {...idProps} />
            </HeaderItem>
          </Into>
          <Into slot="row2">
            <ContestNavTabs className={TABS_PHONE} {...idProps} />
            <DeadlineBadge
              className="flex min-w-0 shrink! text-right text-balance whitespace-normal! max-[400px]:[&_svg]:hidden"
              compact
              {...idProps}
            />
          </Into>
          <Into slot="deadline">
            <HeaderItem className="hidden items-center @3xl:flex" name="deadline">
              <DeadlineBadge className="hidden @3xl:flex @7xl:hidden" compact {...idProps} />
              <DeadlineBadge className="hidden @7xl:flex" {...idProps} />
            </HeaderItem>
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
