import {
  LoginView as JudgeLogin,
  useContestApp,
  useContestStatusQuery,
  ProblemWorkspace as Workspace,
} from "@iamnalinor/better-judge/ui";
import { useParams } from "react-router";

import { ScreenSkeleton } from "./loading.tsx";

export const ProblemWorkspace = () => {
  const { contestId } = useParams();
  const { instance } = useContestApp();
  const status = useContestStatusQuery(
    contestId === undefined ? undefined : { instance, contestId },
  );
  return status.isLoading ? <ScreenSkeleton /> : <Workspace sessionFallback={<ScreenSkeleton />} />;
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
  ContestsView,
  NotFoundView,
  RunDetailView,
  RunsView,
  StandingsView,
} from "@iamnalinor/better-judge/ui";
