import { LoginView as JudgeLogin } from "@iamnalinor/better-judge/ui";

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
  ProblemWorkspace,
  RunDetailView,
  RunsView,
  StandingsView,
} from "@iamnalinor/better-judge/ui";
