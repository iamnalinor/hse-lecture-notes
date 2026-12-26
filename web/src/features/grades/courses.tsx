import { useEffect, useRef } from "react";
import { Link, useSearchParams } from "react-router";

import type { GradedCourse } from "#web/domain/grades.ts";

import { formatTotal } from "#web/domain/pud-grading.ts";
import { ArrowLeftIcon, ChevronIcon } from "#web/shared/ui/icons.tsx";

import { CourseGrades } from "./course-grades.tsx";
import { type CourseTotal, useTotals } from "./totals.ts";

/** The open course is in the address: a phone goes back to the list, a link opens the course. */
const COURSE_PARAM = "course";

const Sum = ({ total }: { readonly total: CourseTotal | undefined }) => {
  if (total?.grade !== undefined) {
    return (
      <span className="text-title3 font-semibold text-ink tabular-nums">
        <span className="sr-only">накоплено </span>
        {formatTotal(total.grade.sum)}
      </span>
    );
  }
  if (total?.isLoading === true) {
    return (
      <span aria-hidden="true" className="h-4 w-10 rounded-md bg-wash motion-safe:animate-pulse" />
    );
  }
  // A course that has no total by design says nothing here.
  const isBroken = total !== undefined && total.error !== null;
  return (
    <span className="text-title3 text-faint">
      {isBroken && (
        <>
          <span aria-hidden="true">–</span>
          <span className="sr-only">без суммы</span>
        </>
      )}
    </span>
  );
};

type ListProps = {
  readonly courses: readonly GradedCourse[];
  readonly pickedId: string;
  readonly totals: ReadonlyMap<string, CourseTotal>;
};

const CourseList = ({ courses, pickedId, totals }: ListProps) => (
  <nav aria-label="Курсы">
    <p aria-hidden="true" className="flex justify-end pb-2 text-footnote text-muted lg:pr-3">
      Накоплено
    </p>
    <ul className="divide-y divide-rule border-y border-ink/80 lg:divide-y-0 lg:border-b-0 lg:pt-1.5">
      {courses.map((course) => {
        const isPicked = course.id === pickedId;
        return (
          <li key={course.id}>
            <Link
              aria-current={isPicked ? "true" : undefined}
              className={`group flex min-h-16 items-center gap-4 py-3 text-ink no-underline transition-colors duration-150 hover:bg-wash/60 lg:min-h-14 lg:rounded-lg lg:px-3 lg:py-2.5 ${isPicked ? "lg:bg-wash lg:hover:bg-wash" : ""}`}
              data-course={course.id}
              to={{ search: `?${COURSE_PARAM}=${encodeURIComponent(course.id)}` }}
            >
              <span className="min-w-0 flex-1 text-body/snug font-semibold text-pretty">
                {course.title}
              </span>
              <Sum total={totals.get(course.id)} />
              <span className="-mr-1 shrink-0 text-faint group-hover:text-muted lg:hidden">
                <ChevronIcon size={18} />
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  </nav>
);

const BackToList = () => (
  <Link
    className="hit-44 relative mb-4 -ml-1 inline-flex h-10 items-center gap-2 pr-2 pl-1 text-subhead font-semibold text-muted no-underline hover:text-ink lg:hidden"
    data-back
    to={{ search: "" }}
  >
    <ArrowLeftIcon size={18} />
    Все курсы
  </Link>
);

const MISSING: CourseTotal = {
  error: null,
  grade: undefined,
  isLoading: false,
  retry: () => {
    // a course outside the map has nothing to load
  },
};

/** On a phone the list and the course replace each other: the focus follows, or it would be lost with the link. */
const useFocusOnSwitch = (askedId: string | undefined) => {
  const ref = useRef<HTMLDivElement>(null);
  const shownRef = useRef(askedId);
  useEffect(() => {
    const previous = shownRef.current;
    shownRef.current = askedId;
    const back = ref.current?.querySelector<HTMLElement>("[data-back]");
    // Hidden on a laptop, where both stay.
    const isPhone =
      back !== undefined && back !== null && getComputedStyle(back).display !== "none";
    if (previous === askedId || !isPhone) {
      return;
    }
    if (askedId === undefined) {
      ref.current
        ?.querySelector<HTMLElement>(`[data-course="${CSS.escape(previous ?? "")}"]`)
        ?.focus();
    } else {
      back.focus();
    }
  }, [askedId]);
  return ref;
};

/**
One course at a time. A laptop shows the list beside the course; a phone shows the list first and the course
instead of it, with a way back.
*/
export const Courses = ({ courses }: { readonly courses: readonly GradedCourse[] }) => {
  const [params] = useSearchParams();
  const totals = useTotals(courses);
  const asked = courses.find((course) => course.id === params.get(COURSE_PARAM));
  const picked = asked ?? courses[0];
  const ref = useFocusOnSwitch(asked?.id);
  if (picked === undefined) {
    return <p className="text-body text-muted">Оценок пока нет.</p>;
  }
  const grades = <CourseGrades course={picked} total={totals.get(picked.id) ?? MISSING} />;
  if (courses.length === 1) {
    return grades;
  }
  return (
    <div className="lg:grid lg:grid-cols-[19rem_minmax(0,1fr)] lg:items-start lg:gap-14" ref={ref}>
      <div className={asked === undefined ? "" : "max-lg:hidden"}>
        <CourseList courses={courses} pickedId={picked.id} totals={totals} />
      </div>
      <div className={asked === undefined ? "max-lg:hidden" : ""}>
        <BackToList />
        {grades}
      </div>
    </div>
  );
};
