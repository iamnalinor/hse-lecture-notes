import { Link, useParams } from "react-router";

import { type CourseInfo, lecturerName } from "#web/domain/courses.ts";

import { useCourse } from "#web/api/use-course.ts";
import { COURSE_DOC_BUTTONS } from "#web/domain/course-docs.ts";
import { dayMonth } from "#web/domain/dates.ts";
import { latestLecture } from "#web/domain/lectures.ts";
import { paths } from "#web/domain/paths.ts";
import { BjEntryMark } from "#web/shared/layout/bj-brand.tsx";
import { ContestEntryLink } from "#web/shared/layout/contest-entry-link.tsx";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "#web/shared/ui/button.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";
import { useToday } from "#web/shared/ui/today.ts";

import { LectureTable } from "./lecture-table.tsx";
import { PrepRow } from "./prep-row.tsx";
import { CourseSources, TEXT_LINK } from "./sources.tsx";

export const Component = () => {
  const { course: courseId } = useParams();
  const { hasProgram, info, lectures, preps } = useCourse(courseId);
  const today = useToday();
  const current = latestLecture(lectures, today);
  useDocumentTitle(info.name);

  return (
    <div className="mx-auto max-w-[1100px] px-4 sm:px-8">
      <section className="border-b border-rule py-10 lg:pt-14">
        <h1 className="mt-2.5 mb-3.5 text-large leading-none font-bold tracking-tight sm:text-display">
          {info.name}
        </h1>
        <p className="max-w-160 text-body/relaxed text-ink/80 sm:text-title3/relaxed">
          {info.summary}
        </p>
        <div className="mt-5.5 flex flex-wrap gap-x-6.5 gap-y-1 text-subhead text-muted">
          <span>
            {info.lecturer === undefined ? (
              lecturerName(info)
            ) : (
              <>
                Лектор <LecturerLink lecturer={info.lecturer} />
              </>
            )}
          </span>
          <span>
            Лекции по <b className="font-semibold text-ink">{info.weekdayDative}</b>
          </span>
        </div>
        <nav aria-label="Материалы курса" className="mt-6 flex flex-wrap gap-2">
          <div className="flex max-w-full min-w-0 flex-wrap gap-2">
            {current !== undefined && (
              <Link className={BUTTON_PRIMARY} to={paths.lecture(info.id, current.weekId)}>
                Читать лекцию {current.lecture}{" "}
                <span className="font-normal opacity-75">·&nbsp;{dayMonth(current.date)}</span>
              </Link>
            )}
            <Link className={BUTTON_SECONDARY} to={paths.theory(info.id)}>
              Теория
            </Link>
            {hasProgram && (
              <Link className={BUTTON_SECONDARY} to={paths.program(info.id)}>
                {COURSE_DOC_BUTTONS.program}
              </Link>
            )}
          </div>
          {info.id === "aiya" && <ContestsLink />}
        </nav>
        <PrepRow course={info.id} preps={preps} today={today} />
      </section>
      <section className="py-9">
        <h2 className="mb-2 text-title3 font-semibold">Лекции</h2>
        <LectureTable course={info.id} current={current?.weekId} lectures={lectures} />
      </section>
      <CourseSources course={info.id} />
    </div>
  );
};

/** Way into the contests section from the course the contests belong to. */
function ContestsLink() {
  return (
    <ContestEntryLink className={BUTTON_SECONDARY}>
      <BjEntryMark />
      Перейти в ejudge
    </ContestEntryLink>
  );
}

/** The lecturer's name, linked to their profile on hse.ru. */
function LecturerLink({ lecturer }: { readonly lecturer: NonNullable<CourseInfo["lecturer"]> }) {
  return (
    <a className={TEXT_LINK} href={lecturer.url} rel="noreferrer" target="_blank">
      {lecturer.name}
    </a>
  );
}
