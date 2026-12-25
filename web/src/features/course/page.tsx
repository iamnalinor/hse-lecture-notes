import { Link, useParams } from "react-router";

import type { CourseInfo } from "#web/domain/courses.ts";

import { useCourse } from "#web/api/use-course.ts";
import { dayMonth } from "#web/domain/dates.ts";
import { latestLecture } from "#web/domain/lectures.ts";
import { paths } from "#web/domain/paths.ts";
import { BjEntryMark } from "#web/shared/layout/bj-brand.tsx";
import { ContestEntryLink } from "#web/shared/layout/contest-entry-link.tsx";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "#web/shared/ui/button.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";
import { PudLink } from "#web/shared/ui/pud-link.tsx";
import { useToday } from "#web/shared/ui/today.ts";

import { LectureModules } from "./lecture-modules.tsx";
import { PrepRow } from "./prep-row.tsx";
import { CourseSources, TEXT_LINK } from "./sources.tsx";

/** A heading only the side column needs: in the one flow of a phone its content explains itself. */
const ASIDE_HEADING = "mb-2 text-title3 font-semibold max-lg:hidden";

export const Component = () => {
  const { course: courseId } = useParams();
  const { hasSyllabus, info, lectures, preps } = useCourse(courseId);
  const today = useToday();
  const current = latestLecture(lectures, today);
  useDocumentTitle(info.name);

  return (
    <div className="mx-auto max-w-page px-4 sm:px-8">
      <div className={LAYOUT}>
        <header className="w-full lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:pb-6">
          <h1 className="mt-2.5 mb-3.5 text-large leading-none font-bold tracking-tight sm:text-display">
            {info.name}
          </h1>
          <p className="max-w-160 text-body/relaxed text-ink/80 sm:text-title3/relaxed">
            {info.summary}
          </p>
        </header>
        <About info={info} />
        {current !== undefined && (
          <Link
            className={`${BUTTON_PRIMARY} lg:col-start-1 lg:row-start-3 lg:justify-self-start`}
            to={paths.lecture(info.id, current.weekId)}
          >
            Читать лекцию {current.lecture}{" "}
            <span className="font-normal opacity-75">·&nbsp;{dayMonth(current.date)}</span>
          </Link>
        )}
        <div className="max-lg:contents lg:col-start-2 lg:row-span-3 lg:row-start-2 lg:pt-8">
          <Materials hasSyllabus={hasSyllabus} info={info} />
          <PrepRow course={info.id} preps={preps} today={today} />
          <CourseSources className="mt-8 max-lg:hidden" course={info.id} />
        </div>
        <section className="w-full min-w-0 pt-10 lg:col-start-1 lg:row-start-4 lg:pt-12">
          <h2 className="mb-4 text-title3 font-semibold">Лекции</h2>
          <LectureModules
            course={info.id}
            current={current?.weekId}
            key={info.id}
            lectures={lectures}
            today={today}
          />
        </section>
        <CourseSources className="mt-10 w-full lg:hidden" course={info.id} />
      </div>
    </div>
  );
};

/**
A phone and a tablet have one flow, in the order of the markup. From `lg` it is two columns: on the left the
header, the button and the lectures, on the right the course, its materials, the preps and the sources. The
rows let the columns run independently: the header spans the row of the short «О курсе», and what the right
column has beyond the button goes to the last, `1fr` row. The order of the markup, and so of the focus, fits
both, except for the sources: they close the page in one flow and the column in the other, so there are two
of them, one of which is always hidden.
*/
const LAYOUT =
  "flex flex-wrap items-start gap-2 pt-10 pb-20 lg:grid lg:grid-cols-[minmax(0,1fr)_19.5rem] lg:grid-rows-[auto_auto_auto_1fr] lg:gap-x-12 lg:gap-y-0 lg:pt-14 xl:gap-x-16";

function About({ info }: { readonly info: CourseInfo }) {
  return (
    <section
      aria-labelledby="course-about"
      className="mt-3.5 mb-4 w-full lg:col-start-2 lg:row-start-1 lg:mt-2.5 lg:mb-0"
    >
      <h2 className={ASIDE_HEADING} id="course-about">
        О курсе
      </h2>
      <div className="flex flex-wrap gap-x-6.5 gap-y-1 text-subhead text-muted lg:flex-col">
        <span>
          Лектор <LecturerLink info={info} />
        </span>
        <span>
          Лекции по <b className="font-semibold text-ink">{info.weekdayDative}</b>
        </span>
      </div>
    </section>
  );
}

function Materials({
  hasSyllabus,
  info,
}: {
  readonly hasSyllabus: boolean;
  readonly info: CourseInfo;
}) {
  return (
    <nav aria-labelledby="course-materials" className="min-w-0">
      <h2 className={ASIDE_HEADING} id="course-materials">
        Материалы
      </h2>
      <div className="flex flex-wrap gap-2">
        <div className="flex gap-2 max-sm:basis-full lg:basis-full">
          <Link className={`${BUTTON_SECONDARY} lg:flex-1`} to={paths.theory(info.id)}>
            Теория
          </Link>
          {hasSyllabus && (
            <PudLink className={`${BUTTON_SECONDARY} lg:flex-1`} to={paths.pud(info.id)}>
              ПУД
            </PudLink>
          )}
        </div>
        {info.id === "aiya" && <ContestsLink />}
      </div>
    </nav>
  );
}

/** Way into the contests section from the course the contests belong to. */
function ContestsLink() {
  return (
    <ContestEntryLink className={`${BUTTON_SECONDARY} lg:flex-1`}>
      <BjEntryMark />
      Перейти в ejudge
    </ContestEntryLink>
  );
}

/** The lecturer's name, linked to their profile on hse.ru. */
function LecturerLink({ info }: { readonly info: CourseInfo }) {
  return (
    <a className={TEXT_LINK} href={info.lecturerUrl} rel="noreferrer" target="_blank">
      {info.lecturer}
    </a>
  );
}
