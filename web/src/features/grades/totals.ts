import { useQueries } from "@tanstack/react-query";

import { pudPageQuery } from "#web/api/queries.ts";
import { accumulate, type AccumulatedGrade, type GradedCourse } from "#web/domain/grades.ts";
import { stageKey } from "#web/domain/pud-grading.ts";

export type Share = ReturnType<AccumulatedGrade["byElement"]["get"]>;

export type CourseTotal = {
  /** The formula did not load: the marks are shown alone. */
  readonly error: Error | null;
  readonly grade: AccumulatedGrade | undefined;
  /** The formula is still being loaded. */
  readonly isLoading: boolean;
  readonly retry: () => void;
};

/**
The accumulated grade of every course, counted once for the list and the open course. The formulas are on the site
already; a course without a total (guesses only) asks for none.
*/
export const useTotals = (courses: readonly GradedCourse[]): ReadonlyMap<string, CourseTotal> => {
  const answers = useQueries({
    queries: courses.map((course) => ({
      ...pudPageQuery(course.id),
      enabled: course.hasTotal,
      throwOnError: false,
    })),
  });
  return new Map(
    courses.map((course, at) => {
      const answer = answers[at];
      const stage = answer?.data?.grading.find(
        (item) => stageKey(item) === stageKey({ modules: course.calculator.modules }),
      );
      return [
        course.id,
        {
          error: course.hasTotal ? (answer?.error ?? null) : null,
          grade:
            stage !== undefined && course.hasTotal
              ? accumulate(stage, course.calculator)
              : undefined,
          isLoading: course.hasTotal && answer?.isPending === true,
          retry: () => void answer?.refetch(),
        },
      ];
    }),
  );
};
