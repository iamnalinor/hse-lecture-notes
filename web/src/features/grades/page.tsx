import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

import { isChatConfigured } from "#web/api/chat/http.ts";
import { GradesError, gradesQuery } from "#web/api/grades.ts";
import { type Grades, GRADES_TITLE, type Student, studentLabel } from "#web/domain/grades.ts";
import { captchaHooks } from "#web/shared/captcha/captcha-hooks.ts";
import { TelegramIcon } from "#web/shared/chat/icons.tsx";
import { saveStudent, useStudent } from "#web/shared/grading/student.ts";
import { BUTTON_SECONDARY } from "#web/shared/ui/button.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";
import { SignOutIcon } from "#web/shared/ui/icons.tsx";
import { useBrowserValue } from "#web/shared/ui/use-browser-value.ts";

import { Courses } from "./courses.tsx";
import { StudentForm } from "./student-form.tsx";

const BOT = "grades_hse_bot";

const BotLink = () => (
  <p className="mt-3 flex items-center gap-2 text-subhead text-ink">
    <TelegramIcon className="size-4 shrink-0" />
    <span>
      Следи за новыми оценками в{" "}
      <a
        className="font-semibold text-inherit no-underline hover:underline"
        href={`https://t.me/${BOT}`}
        rel="noreferrer"
        target="_blank"
      >
        @{BOT}
      </a>
    </span>
  </p>
);

type FailureProps = {
  readonly error: Error;
  readonly onRetry: () => void;
  readonly what: string;
};

const Failure = ({ error, onRetry, what }: FailureProps) => (
  <div className="mb-8 flex flex-wrap items-center gap-x-4 gap-y-3" role="alert">
    <p className="text-subhead text-pretty text-red">
      {what} {error.message}
    </p>
    <button className={BUTTON_SECONDARY} onClick={onRetry} type="button">
      Повторить
    </button>
  </div>
);

const BAR = "rounded-md bg-wash motion-safe:animate-pulse";

/** The shape of the list and of a course, so that the marks take its place without a jump. */
const Skeleton = () => (
  <div aria-hidden="true" className="lg:grid lg:grid-cols-[19rem_minmax(0,1fr)] lg:gap-14">
    <div className="space-y-3 pt-8">
      {["w-40", "w-52", "w-44", "w-56", "w-36"].map((width) => (
        <div className="flex h-13 items-center justify-between gap-4" key={width}>
          <div className={`${BAR} h-4 ${width}`} />
          <div className={`${BAR} h-4 w-10`} />
        </div>
      ))}
    </div>
    <div className="hidden space-y-4 lg:block">
      <div className={`${BAR} mb-6 h-7 w-56`} />
      {["w-28", "w-20", "w-36", "w-24", "w-32", "w-20"].map((width) => (
        <div className="flex h-9 items-center justify-between gap-4" key={width}>
          <div className={`${BAR} h-4 ${width}`} />
          <div className={`${BAR} h-4 w-40`} />
        </div>
      ))}
    </div>
  </div>
);

type Answer = UseQueryResult<Grades>;

/** What there is instead of the marks on a return visit. */
const Waiting = ({ error, isFetching, isPaused, refetch }: Answer) => {
  if (error !== null && !isFetching) {
    return (
      <Failure error={error} onRetry={() => void refetch()} what="Не удалось загрузить оценки." />
    );
  }
  return (
    <div role="status">
      {isPaused ? (
        <p className="text-subhead text-muted">Нет сети. Загрузим оценки, когда она появится.</p>
      ) : (
        <span className="sr-only">Загружаем оценки</span>
      )}
      <Skeleton />
    </div>
  );
};

const Greeting = ({
  onSignOut,
  student,
}: {
  readonly onSignOut: () => void;
  readonly student: Student;
}) => (
  <p className="flex items-center gap-1 text-body font-semibold text-ink sm:-mr-2 sm:pt-3">
    {studentLabel(student)}
    <button
      aria-label="Выйти"
      className="hit-44 relative flex size-9 cursor-pointer items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:bg-wash hover:text-ink"
      onClick={onSignOut}
      title="Выйти"
      type="button"
    >
      <SignOutIcon size={19} />
    </button>
  </p>
);

const Page = ({
  children,
  greeting,
}: {
  readonly children?: ReactNode;
  readonly greeting?: ReactNode;
}) => (
  <div className="mx-auto max-w-5xl px-4 py-6 sm:px-8 sm:pb-10 lg:pt-12">
    <header className="mb-10 flex flex-wrap items-start justify-between gap-x-8 gap-y-5">
      <div>
        <h1 className="text-large leading-[1.12] font-bold tracking-tight sm:text-display">
          {GRADES_TITLE}
        </h1>
        <BotLink />
      </div>
      {greeting}
    </header>
    <div className="min-h-96">{children}</div>
  </div>
);

type SignInProps = {
  readonly error?: string;
  /** After signing out: the button that had the focus is gone. */
  readonly isFocused?: boolean;
  /** What the fields start with. */
  readonly student: Student | undefined;
};

/** The student is remembered only when the sheets know them: a typo stays in the form. */
const SignIn = ({ error, isFocused = false, student: initial }: SignInProps) => {
  const client = useQueryClient();
  const remembered = useStudent();
  return (
    <StudentForm
      error={error}
      isFocused={isFocused}
      onSubmit={async (student) => {
        await client.query(gradesQuery(student, captchaHooks));
        // Saving anew would empty the calculator.
        if (remembered?.name !== student.name || remembered.group !== student.group) {
          saveStudent(student);
        }
      }}
      student={initial}
    />
  );
};

type StudentGradesProps = { readonly onSignOut: () => void; readonly student: Student };

const StudentGrades = ({ onSignOut, student }: StudentGradesProps) => {
  const answer = useQuery(gradesQuery(student, captchaHooks));
  const { data, error, isFetching, refetch } = answer;
  const greeting = <Greeting onSignOut={onSignOut} student={student} />;
  if (error instanceof GradesError && error.isAboutStudent) {
    return (
      <Page greeting={greeting}>
        <SignIn error={error.message} student={student} />
      </Page>
    );
  }
  return (
    <Page greeting={greeting}>
      {data !== undefined && error !== null && !isFetching && (
        <Failure
          error={error}
          onRetry={() => void refetch()}
          what="Не удалось обновить оценки, ниже прежние."
        />
      )}
      {data === undefined ? <Waiting {...answer} /> : <Courses courses={data.courses} />}
    </Page>
  );
};

const Content = () => {
  const client = useQueryClient();
  const student = useStudent();
  const [signedOut, setSignedOut] = useState<Student>();
  if (!isChatConfigured()) {
    return (
      <Page>
        <p className="text-body text-muted">В этой сборке сайта не задан адрес API.</p>
      </Page>
    );
  }
  if (student === undefined) {
    return (
      <Page>
        <SignIn isFocused={signedOut !== undefined} student={signedOut} />
      </Page>
    );
  }
  return (
    <StudentGrades
      key={`${student.name}/${student.group}`}
      onSignOut={() => {
        setSignedOut(student);
        client.removeQueries({ queryKey: gradesQuery(student, captchaHooks).queryKey });
        saveStudent(undefined);
      }}
      student={student}
    />
  );
};

export const Component = () => {
  // The published page does not know whether this browser remembers a student.
  const isReady = useBrowserValue(() => true, false);
  useDocumentTitle(GRADES_TITLE);
  return isReady ? <Content /> : <Page />;
};
