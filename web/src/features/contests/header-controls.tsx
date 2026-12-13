import {
  AccountMenu,
  Clock,
  ConnectionBanner,
  contestHref,
  ContestNavTabs,
  ContestProgressBadge,
  contestQueryKeys,
  DeadlineBadge,
  useContestApp,
  useContestStatusQuery,
  useSession,
} from "@iamnalinor/better-judge/ui";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

import { HeaderItem } from "#web/shared/layout/header-item.tsx";
import {
  type HeaderSlotName,
  setHeaderContestOpen,
  useHeaderSlot,
} from "#web/shared/layout/header-slots.ts";
import { OverflowFade } from "#web/shared/ui/overflow-fade.tsx";

import { contestRouter, type getContestRuntime } from "./app.ts";
import { hseDeadlineHeaderLabel, nextHseDeadlineTransitionMs } from "./hse-adapter/hse-adapter.ts";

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

const TABS_PHONE = "shrink-0 sm:-ml-3";
const TABS_WIDE = "@3xl:col-start-2 @3xl:row-start-1";

/** The contest's id, the way every screen of the section has it in the path: `/ejudge/<id>/…`. */
export const contestIdOf = (pathname: string): string | undefined => {
  const first = pathname.split("/").filter((part) => part !== "")[1];
  return first === undefined || first === "login" ? undefined : first;
};

const MAX_TIMEOUT_MS = 2_147_483_647;

const useHsePenaltyLabel = (deadlineAt: number | undefined, clockOffsetMs: number) => {
  const [clockMs, setClockMs] = useState(() => Date.now());
  const nowMs = clockMs + clockOffsetMs;
  const waitMs =
    deadlineAt === undefined ? undefined : nextHseDeadlineTransitionMs(deadlineAt, nowMs);

  useEffect(() => {
    if (waitMs === undefined) {
      return;
    }
    const timer = globalThis.setTimeout(
      () => {
        setClockMs(Date.now());
      },
      Math.min(waitMs + 50, MAX_TIMEOUT_MS),
    );
    return () => {
      globalThis.clearTimeout(timer);
    };
  }, [waitMs, clockMs]);

  return deadlineAt === undefined ? undefined : hseDeadlineHeaderLabel(deadlineAt, nowMs);
};

/** Live HSE header deadline: standard BJ badge before the deadline, then 0.75x and 0.5x without reload. */
export const HseDeadlineBadge = ({ contestId }: { readonly contestId: string }) => {
  const app = useContestApp();
  const ref = { contestId, instance: app.instance };
  const session = useSession(ref);
  const status = useContestStatusQuery(ref).data;
  const deadlines = useQuery({
    enabled: session?.deadlines !== undefined,
    queryKey: contestQueryKeys.deadlines(ref, session?.user.id ?? ""),
    queryFn: async ({ signal }) => (await session?.deadlines?.load(signal)) ?? [],
    refetchOnWindowFocus: false,
  }).data;
  const penaltyLabel = useHsePenaltyLabel(deadlines?.[0]?.at, status?.clockOffsetMs ?? 0);
  if (penaltyLabel === undefined) {
    return <DeadlineBadge contestId={contestId} />;
  }
  return (
    <span className="inline-flex flex-none items-center gap-1.5 text-footnote font-normal whitespace-nowrap text-muted">
      <Clock size={14} />
      {penaltyLabel}
    </span>
  );
};

const Crumb = ({ contestId, title }: { readonly contestId: string; readonly title: string }) => {
  const Link = contestRouter.Link;
  const fullName = `${contestId} · ${title}`;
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
          <OverflowFade>
            <span className="max-md:hidden">{contestId} · </span>
            {title}
          </OverflowFade>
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
          <Into slot="deadline">
            <HeaderItem className="hidden md:flex" name="deadline">
              <HseDeadlineBadge contestId={contestId} />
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
