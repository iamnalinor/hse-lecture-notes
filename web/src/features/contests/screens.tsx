import { LoginView as JudgeLogin } from "@iamnalinor/better-judge/ui";

export const LoginView = () => (
  <JudgeLogin
    footnote={
      <p className="text-footnote text-muted">
        Мы не храним и не собираем твои данные, в том числе пароли и решения, а также не имеем к ним
        доступа.{" "}
        <a
          className="underline"
          href="https://github.com/iamnalinor/hse-lecture-notes/blob/cd43c615dab006503f2f6aef2c2fcfdd74f9f9f3/README.md#ejudge"
          rel="noreferrer"
          target="_blank"
        >
          Как проверить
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
