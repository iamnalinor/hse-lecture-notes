import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";

import { isChatConfigured } from "#web/api/chat/http.ts";
import { GradesError, gradesQuery } from "#web/api/grades.ts";
import { type Grades, GRADES_TITLE, type Student, studentLabel } from "#web/domain/grades.ts";
import { paths } from "#web/domain/paths.ts";
import { captchaHooks } from "#web/shared/captcha/captcha-hooks.ts";
import { saveStudent, useStudent } from "#web/shared/grading/student.ts";
import { BUTTON_SECONDARY, LINK_BUTTON } from "#web/shared/ui/button.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";
import { CalculatorIcon } from "#web/shared/ui/icons.tsx";
import { Spinner } from "#web/shared/ui/spinner.tsx";
import { useBrowserValue } from "#web/shared/ui/use-browser-value.ts";

import { CourseGrades } from "./course-grades.tsx";
import { StudentForm } from "./student-form.tsx";

const BOT = "grades_hse_bot";

const BotLink = () => (
  <p className="text-subhead text-muted">
    Следи за новыми оценками в{" "}
    <a
      className="font-semibold text-def no-underline hover:underline"
      href={`https://t.me/${BOT}`}
      rel="noreferrer"
      target="_blank"
    >
      @{BOT}
    </a>
  </p>
);

type FailureProps = {
  readonly error: Error;
  readonly onRetry: () => void;
  readonly what: string;
};

const Failure = ({ error, onRetry, what }: FailureProps) => (
  <div className="mb-8 space-y-3" role="alert">
    <p className="text-body text-red">
      {what} {error.message}
    </p>
    <button className={BUTTON_SECONDARY} onClick={onRetry} type="button">
      Повторить
    </button>
  </div>
);

type Answer = UseQueryResult<Grades>;

/** What there is instead of the marks. */
const Waiting = ({ error, isFetching, isPaused, refetch }: Answer) => {
  if (isFetching) {
    return (
      <p className="flex items-center gap-2.5 text-body text-muted" role="status">
        <Spinner /> Загружаем оценки
      </p>
    );
  }
  if (isPaused) {
    return (
      <p className="text-body text-muted" role="status">
        Нет сети. Загрузим оценки, когда она появится.
      </p>
    );
  }
  return error === null ? null : (
    <Failure error={error} onRetry={() => void refetch()} what="Не удалось загрузить оценки." />
  );
};

const Courses = ({ courses }: Grades) =>
  courses.length === 0 ? (
    <p className="text-body text-muted">Оценок пока нет.</p>
  ) : (
    <div className="space-y-12">
      {courses.map((course) => (
        <CourseGrades course={course} key={course.id} />
      ))}
    </div>
  );

const StudentGrades = ({ student }: { readonly student: Student }) => {
  const [isEditing, setIsEditing] = useState(false);
  const client = useQueryClient();
  const answer = useQuery(gradesQuery(student, captchaHooks));
  const { error, refetch } = answer;
  const stopEditing = () => {
    setIsEditing(false);
  };
  const replaceStudent = (next: Student | undefined) => {
    client.removeQueries({ queryKey: gradesQuery(student, captchaHooks).queryKey });
    saveStudent(next);
  };
  const isUnknown = error instanceof GradesError && error.isAboutStudent;
  if (isEditing || isUnknown) {
    return (
      <StudentForm
        error={isUnknown ? error.message : undefined}
        onCancel={isUnknown ? undefined : stopEditing}
        onForget={() => {
          replaceStudent(undefined);
        }}
        onSubmit={(next) => {
          stopEditing();
          if (next.name === student.name && next.group === student.group) {
            void refetch();
          } else {
            replaceStudent(next);
          }
        }}
        student={student}
      />
    );
  }
  return (
    <>
      <p className="mb-8 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-title3 font-semibold text-ink">{studentLabel(student)}</span>
        <button
          className={LINK_BUTTON}
          onClick={() => {
            setIsEditing(true);
          }}
          type="button"
        >
          Изменить
        </button>
      </p>
      {answer.data !== undefined && error !== null && !answer.isFetching && (
        <Failure
          error={error}
          onRetry={() => void refetch()}
          what="Не удалось обновить оценки, ниже прежние."
        />
      )}
      {answer.data === undefined ? <Waiting {...answer} /> : <Courses {...answer.data} />}
    </>
  );
};

const Content = () => {
  const student = useStudent();
  if (!isChatConfigured()) {
    return <p className="text-body text-muted">В этой сборке сайта не задан адрес API.</p>;
  }
  return student === undefined ? (
    <StudentForm
      error={undefined}
      onCancel={undefined}
      onForget={undefined}
      onSubmit={saveStudent}
      student={undefined}
    />
  ) : (
    <StudentGrades key={`${student.name}/${student.group}`} student={student} />
  );
};

export const Component = () => {
  // The published page does not know whether this browser remembers a student.
  const isReady = useBrowserValue(() => true, false);
  useDocumentTitle(GRADES_TITLE);

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-8 sm:pb-10 lg:pt-12">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
        <h1 className="text-large leading-[1.12] font-bold tracking-tight sm:text-display">
          {GRADES_TITLE}
        </h1>
        <Link className={BUTTON_SECONDARY} to={paths.calculator()}>
          <CalculatorIcon size={17} />
          Калькулятор
        </Link>
      </div>
      <div className="min-h-64">{isReady && <Content />}</div>
      <div className="mt-10 border-t border-rule pt-5">
        <BotLink />
      </div>
    </div>
  );
};
