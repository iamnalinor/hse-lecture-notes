import {
  contestQueryKeys,
  LoginView as JudgeLogin,
  StandingsView as JudgeStandings,
  useContestApp,
  useContestStatusQuery,
  useSession,
  ProblemWorkspace as Workspace,
} from "@iamnalinor/better-judge/ui";
import { notifyManager } from "@tanstack/react-query";
import { type ComponentProps, type ReactNode, useCallback, useSyncExternalStore } from "react";
import { useOutletContext, useParams } from "react-router";

import { ScreenSkeleton } from "./loading.tsx";

const TaskStripOverlay = () => (
  <div
    aria-hidden="true"
    className="flex items-center gap-1 rounded-lg border border-rule bg-card px-3 min-[1024px]:hidden"
    data-contest-task-strip-placeholder=""
  >
    <div className="grid h-8 w-full grid-cols-[repeat(auto-fill,minmax(40px,1fr))] gap-x-1 overflow-hidden">
      {Array.from({ length: 24 }, (_, index) => (
        <div className="h-8 rounded-md bg-wash motion-safe:animate-pulse" key={index} />
      ))}
    </div>
  </div>
);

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
  // Observe the variant query owned by Better Judge without starting a fetch.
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
      {isVariantPending && <TaskStripOverlay />}
    </div>
  );
};

export const LoginView = () => (
  <JudgeLogin
    footnote={
      <>
        <p className="-order-1 m-0 -mt-6 mb-3 text-subhead text-muted" data-login-hint="">
          Используй свои данные от contest.solutions
        </p>
        <p className="m-0 mt-1 text-subhead text-muted">
          Мы не храним и не собираем твои данные, в том числе пароли и решения, а также не имеем к
          ним доступа.{" "}
          <a
            className="font-semibold whitespace-nowrap text-ink underline decoration-(--rule2) underline-offset-[3px]"
            href="https://github.com/iamnalinor/hse-lecture-notes#ejudge"
            rel="noreferrer"
            target="_blank"
          >
            Подробнее
          </a>
        </p>
      </>
    }
  />
);

export const StandingsView = () => {
  const hasPreviousScreen = useOutletContext<boolean>();
  const navigation: ComponentProps<typeof JudgeStandings> & {
    readonly previousScreen?: ReactNode;
  } = hasPreviousScreen ? { previousScreen: <span data-standings-grace="" hidden /> } : {};
  return <JudgeStandings {...navigation} />;
};

export { ContestsView, NotFoundView, RunDetailView, RunsView } from "@iamnalinor/better-judge/ui";
