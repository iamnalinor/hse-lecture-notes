import {
  contestQueryKeys,
  ContestsView as JudgeCatalog,
  LoginView as JudgeLogin,
  StandingsView as JudgeStandings,
  useAccountUser,
  useContestApp,
  useContestStatusQuery,
  useSession,
  ProblemWorkspace as Workspace,
} from "@iamnalinor/better-judge/ui";
import { notifyManager } from "@tanstack/react-query";
import { type ComponentProps, type ReactNode, useCallback, useSyncExternalStore } from "react";
import { useOutletContext, useParams } from "react-router";

import { HsePageError } from "./hse-page-error.tsx";
import { ScreenSkeleton, TaskStripSkeleton } from "./loading.tsx";

export const ProblemWorkspace = () => {
  const { contestId } = useParams();
  const { instance, queryClient } = useContestApp();
  const ref = { instance, contestId: contestId ?? "" };
  const status = useContestStatusQuery(contestId === undefined ? undefined : ref);
  const session = useSession(ref);
  const subscribe = useCallback(
    (listener: () => void) =>
      queryClient.getQueryCache().subscribe(notifyManager.batchCalls(listener)),
    [queryClient],
  );
  // Observe the variant query owned by Better Judge 0.0.7 without starting a fetch.
  const isVariantPending = useSyncExternalStore(
    subscribe,
    () => {
      if (session?.variant === undefined || (status.data?.problems.length ?? 0) === 0) {
        return false;
      }
      const { id, displayName } = session.user;
      const state = queryClient.getQueryState([...contestQueryKeys.variant(ref, id), displayName]);
      return state === undefined || state.status === "pending";
    },
    () => false,
  );

  return status.isLoading ? (
    <ScreenSkeleton />
  ) : (
    <div className="contents" data-contest-workspace="">
      <Workspace sessionFallback={<ScreenSkeleton />} />
      {isVariantPending && <TaskStripSkeleton />}
    </div>
  );
};

export const LoginView = () => (
  <JudgeLogin
    footnote={
      <p className="m-0 mt-1 text-subhead text-muted">
        Мы не храним и не собираем твои данные, в том числе пароли и решения, а также не имеем к ним
        доступа.{" "}
        <a
          className="font-semibold whitespace-nowrap text-ink underline decoration-(--rule2) underline-offset-[3px]"
          href="https://github.com/iamnalinor/hse-lecture-notes#ejudge"
          rel="noreferrer"
          target="_blank"
        >
          Подробнее
        </a>
      </p>
    }
  />
);
export {
  NotFoundView,
  RunDetailView,
  RunsView,
} from "@iamnalinor/better-judge/ui";

export const ContestsView = () => {
  const { instance } = useContestApp();
  const user = useAccountUser();
  const key = contestQueryKeys.catalog(instance);
  return (
    <HsePageError keys={[user === undefined ? key : [...key, user.id]]}>
      <JudgeCatalog />
    </HsePageError>
  );
};

export const StandingsView = () => {
  const { instance } = useContestApp();
  const { contestId = "" } = useParams();
  const ref = { instance, contestId };
  const user = useSession(ref)?.user;
  const keys =
    user === undefined
      ? []
      : [
          [...contestQueryKeys.standingsAvailability(ref, user.id), user.displayName],
          contestQueryKeys.standings(ref, user.id),
        ];
  const hasPreviousScreen = useOutletContext<boolean>();
  // The host keeps the old outlet only while Better Judge renders this fallback.
  const navigation: ComponentProps<typeof JudgeStandings> & {
    readonly previousScreen?: ReactNode;
  } = hasPreviousScreen ? { previousScreen: <span data-standings-grace="" hidden /> } : {};
  return (
    <HsePageError keys={keys}>
      <JudgeStandings {...navigation} />
    </HsePageError>
  );
};
