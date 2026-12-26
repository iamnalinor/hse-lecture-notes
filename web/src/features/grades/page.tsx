import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { isChatConfigured } from "#web/api/chat/http.ts";
import { GradesError, gradesQuery } from "#web/api/grades.ts";
import {
  type Grades,
  GRADES_TITLE,
  type Student,
  studentLabel,
  updatedAt,
} from "#web/domain/grades.ts";
import { captchaHooks } from "#web/shared/captcha/captcha-hooks.ts";
import { TelegramIcon } from "#web/shared/chat/icons.tsx";
import { keepGrades, loadGrades } from "#web/shared/grading/student-record.ts";
import { saveStudent, useStudent } from "#web/shared/grading/student.ts";
import { BUTTON_SECONDARY } from "#web/shared/ui/button.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";
import { PencilIcon, SignOutIcon } from "#web/shared/ui/icons.tsx";
import { Spinner } from "#web/shared/ui/spinner.tsx";
import { useBrowserValue } from "#web/shared/ui/use-browser-value.ts";

import { Courses } from "./courses.tsx";
import { StudentForm } from "./student-form.tsx";

const BOT = "grades_hse_bot";

const BotLink = () => (
  <p className="text-subhead text-ink">
    Следи за новыми оценками в{" "}
    <a
      className="font-semibold whitespace-nowrap text-inherit no-underline hover:underline"
      href={`https://t.me/${BOT}`}
      rel="noreferrer"
      target="_blank"
    >
      <TelegramIcon className="mr-1 ml-0.5 inline-block size-4 align-[-0.15em]" />@{BOT}
    </a>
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
      {["w-28", "w-20", "w-36", "w-24", "w-32", "w-16"].map((width) => (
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
    <>
      {isPaused && (
        <p className="text-subhead text-muted" role="status">
          Нет сети. Загрузим оценки, когда она появится.
        </p>
      )}
      <Skeleton />
    </>
  );
};

const UPDATED = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  month: "long",
  timeZone: "Europe/Moscow",
});

/** How fresh the marks are, and whether newer ones are on their way. The line keeps its height without a word. */
const Freshness = ({ data, isFetching }: Pick<Answer, "data" | "isFetching">) => {
  const at = data === undefined ? undefined : updatedAt(data);
  return (
    <p className="flex min-h-5 items-center gap-2 text-footnote text-muted">
      {at === undefined
        ? isFetching && <span aria-hidden="true">Загружаем</span>
        : `Обновлено ${UPDATED.format(at)}`}
      {isFetching && <Spinner />}
      <span className="sr-only" role="status">
        {isFetching && (data === undefined ? "Загружаем оценки" : "Обновляем оценки")}
      </span>
    </p>
  );
};

type SignOutProps = {
  readonly icon: ReactNode;
  readonly label: string;
  readonly onSignOut: () => void;
};

const SignOutButton = ({ icon, label, onSignOut }: SignOutProps) => (
  <button
    aria-label={label}
    className="hit-44 relative flex size-9 cursor-pointer items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:bg-wash hover:text-ink"
    onClick={onSignOut}
    title={label}
    type="button"
  >
    {icon}
  </button>
);

const Page = ({
  children,
  greeting,
}: {
  readonly children: ReactNode;
  readonly greeting: ReactNode;
}) => (
  <div className="mx-auto max-w-5xl px-4 py-6 sm:px-8 sm:pb-10 lg:pt-12">
    <header className="mb-10 flex flex-wrap items-start justify-between gap-x-8 gap-y-5">
      <div>
        <h1 className="text-large leading-[1.12] font-bold tracking-tight sm:text-display">
          {GRADES_TITLE}
        </h1>
        <div className="mt-3">
          <BotLink />
        </div>
      </div>
      {greeting}
    </header>
    <div className="min-h-96">{children}</div>
  </div>
);

/** One narrow column in the middle of the screen, like the sign-in of the contests. */
const Entry = ({
  action,
  children,
}: {
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) => (
  <div className="flex min-h-[calc(100dvh-var(--top-bar-height))] items-center px-4 pt-8 pb-24 sm:px-6 sm:pb-32">
    <div className="mx-auto w-full max-w-95">
      <div className="mb-3 flex items-center justify-between gap-4">
        <h1 className="text-headline font-bold tracking-[-0.01em] text-ink">{GRADES_TITLE}</h1>
        {action}
      </div>
      <BotLink />
      <div className="mt-8">{children}</div>
    </div>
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
  // Signing out while the marks are on their way must not end with the student remembered again.
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  return (
    <StudentForm
      error={error}
      isFocused={isFocused}
      onSubmit={async (student) => {
        await client.query(gradesQuery(student, captchaHooks));
        // Saving anew would empty the calculator.
        const isKnown = remembered?.name === student.name && remembered.group === student.group;
        if (!isKnown && mountedRef.current) {
          saveStudent(student);
        }
      }}
      student={initial}
    />
  );
};

type StudentGradesProps = { readonly onSignOut: () => void; readonly student: Student };

const StudentGrades = ({ onSignOut, student }: StudentGradesProps) => {
  const answer = useQuery({
    ...gradesQuery(student, captchaHooks),
    // The marks of the last visit are shown at once and are old from the start: every visit asks for new ones.
    initialData: () => loadGrades(student),
    initialDataUpdatedAt: 0,
  });
  const { data, error, isFetching, refetch } = answer;
  useEffect(() => {
    if (data !== undefined) {
      keepGrades(student, data);
    }
  }, [data, student]);
  if (error instanceof GradesError && error.isAboutStudent) {
    return (
      // The fields can be changed right here, so the button only forgets the student.
      <Entry
        action={
          <SignOutButton icon={<SignOutIcon size={19} />} label="Выйти" onSignOut={onSignOut} />
        }
      >
        <SignIn error={error.message} student={student} />
      </Entry>
    );
  }
  return (
    <Page
      greeting={
        <div className="sm:pt-3">
          <p className="flex items-center gap-1 text-body font-semibold text-ink sm:-mr-2">
            {studentLabel(student)}
            <SignOutButton icon={<PencilIcon size={17} />} label="Изменить" onSignOut={onSignOut} />
          </p>
          <Freshness data={data} isFetching={isFetching} />
        </div>
      }
    >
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
      <Entry>
        <p className="text-body text-muted">В этой сборке сайта не задан адрес API.</p>
      </Entry>
    );
  }
  if (student === undefined) {
    return (
      <Entry>
        <SignIn isFocused={signedOut !== undefined} student={signedOut} />
      </Entry>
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
  // The published page does not know whether this browser remembers a student: the heading would jump
  // between the sign-in in the middle and the marks at the top, so nothing is drawn until it is known.
  const isReady = useBrowserValue(() => true, false);
  useDocumentTitle(GRADES_TITLE);
  return isReady ? <Content /> : <h1 className="sr-only">{GRADES_TITLE}</h1>;
};
