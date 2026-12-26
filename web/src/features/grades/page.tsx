import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";

import { isChatConfigured } from "#web/api/chat/http.ts";
import { GradesError, gradesQuery } from "#web/api/grades.ts";
import { type Grades, GRADES_TITLE, type Student, studentLabel } from "#web/domain/grades.ts";
import { captchaHooks } from "#web/shared/captcha/captcha-hooks.ts";
import { saveStudent, useStudent } from "#web/shared/grading/student.ts";
import { BUTTON_SECONDARY, LINK_BUTTON } from "#web/shared/ui/button.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";
import { TelegramIcon } from "#web/shared/ui/icons.tsx";
import { useBrowserValue } from "#web/shared/ui/use-browser-value.ts";

import { Courses } from "./courses.tsx";
import { StudentForm } from "./student-form.tsx";

const BOT = "grades_hse_bot";

const BotLink = () => (
  <p className="mt-3 flex items-center gap-2 text-subhead text-muted">
    <span className="shrink-0 text-def">
      <TelegramIcon size={18} />
    </span>
    <span>
      Следи за новыми оценками в{" "}
      <a
        className="font-semibold text-def no-underline hover:underline"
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

const StudentBar = ({
  onEdit,
  student,
}: {
  readonly onEdit: () => void;
  readonly student: Student;
}) => (
  <p className="mb-6 flex flex-wrap items-baseline gap-x-4 gap-y-1 lg:mb-8">
    <span className="text-body font-semibold text-ink">{studentLabel(student)}</span>
    <button className={LINK_BUTTON} onClick={onEdit} type="button">
      Изменить
    </button>
  </p>
);

type EditProps = {
  readonly error: string | undefined;
  readonly onCancel: (() => void) | undefined;
  readonly onDone: () => void;
  readonly student: Student;
};

/** The form over the marks: the same student asks again, another one replaces them once found. */
const EditStudent = ({ error, onCancel, onDone, student }: EditProps) => {
  const client = useQueryClient();
  const query = gradesQuery(student, captchaHooks);
  return (
    <StudentForm
      error={error}
      onCancel={onCancel}
      onForget={() => {
        client.removeQueries({ queryKey: query.queryKey });
        saveStudent(undefined);
      }}
      onSubmit={async (next) => {
        if (next.name === student.name && next.group === student.group) {
          await client.query({ ...query, staleTime: 0 });
          onDone();
          return;
        }
        await client.query(gradesQuery(next, captchaHooks));
        client.removeQueries({ queryKey: query.queryKey });
        saveStudent(next);
      }}
      student={student}
    />
  );
};

const StudentGrades = ({ student }: { readonly student: Student }) => {
  const [isEditing, setIsEditing] = useState(false);
  const answer = useQuery(gradesQuery(student, captchaHooks));
  const { data, error, isFetching, refetch } = answer;
  const stopEditing = () => {
    setIsEditing(false);
  };
  if (error instanceof GradesError && error.isAboutStudent) {
    return (
      <EditStudent
        error={error.message}
        key="unknown"
        onCancel={undefined}
        onDone={stopEditing}
        student={student}
      />
    );
  }
  if (isEditing) {
    return (
      <EditStudent
        error={undefined}
        key="editing"
        onCancel={stopEditing}
        onDone={stopEditing}
        student={student}
      />
    );
  }
  return (
    <>
      <StudentBar
        onEdit={() => {
          setIsEditing(true);
        }}
        student={student}
      />
      {data !== undefined && error !== null && !isFetching && (
        <Failure
          error={error}
          onRetry={() => void refetch()}
          what="Не удалось обновить оценки, ниже прежние."
        />
      )}
      {data === undefined ? <Waiting {...answer} /> : <Courses courses={data.courses} />}
    </>
  );
};

/** The student is remembered only when the sheets know them: a typo stays in the form. */
const SignIn = () => {
  const client = useQueryClient();
  return (
    <StudentForm
      error={undefined}
      onCancel={undefined}
      onForget={undefined}
      onSubmit={async (student) => {
        await client.query(gradesQuery(student, captchaHooks));
        saveStudent(student);
      }}
      student={undefined}
    />
  );
};

const Content = () => {
  const student = useStudent();
  if (!isChatConfigured()) {
    return <p className="text-body text-muted">В этой сборке сайта не задан адрес API.</p>;
  }
  return student === undefined ? (
    <SignIn />
  ) : (
    <StudentGrades key={`${student.name}/${student.group}`} student={student} />
  );
};

export const Component = () => {
  // The published page does not know whether this browser remembers a student.
  const isReady = useBrowserValue(() => true, false);
  useDocumentTitle(GRADES_TITLE);

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-8 sm:pb-10 lg:pt-12">
      <header className="mb-10">
        <h1 className="text-large leading-[1.12] font-bold tracking-tight sm:text-display">
          {GRADES_TITLE}
        </h1>
        <BotLink />
      </header>
      <div className="min-h-96">{isReady && <Content />}</div>
    </div>
  );
};
