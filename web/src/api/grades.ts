import { type QueryFilters, queryOptions } from "@tanstack/react-query";

import { type Grades, GradesSchema, type Student } from "#web/domain/grades.ts";

import { apiJson, describeApiFailure } from "./chat/http.ts";

/** The answers about the student rather than about the service: the form shows them. */
const STUDENT_STATUSES: ReadonlySet<number> = new Set([400, 404, 409]);

export class GradesError extends Error {
  override readonly name = "GradesError";
  readonly isAboutStudent: boolean;

  constructor(message: string, isAboutStudent: boolean) {
    super(message);
    this.isAboutStudent = isAboutStudent;
  }
}

/** The Worker answers in a form this version of the site does not know: the tab was opened before an update. */
export class OutdatedSiteError extends Error {
  override readonly name = "OutdatedSiteError";
}

const fetchGrades = async ({ group, name }: Student): Promise<Grades> => {
  // Without the signal of the query: `apiJson` has a time limit of its own, and older Safari cannot join two
  // (`AbortSignal.any`).
  const answer = await apiJson(
    "/v1/grades",
    {
      body: JSON.stringify({ group, name }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    },
    { shouldSendSession: false },
  );
  if (!answer.ok) {
    throw new GradesError(describeApiFailure(answer), STUDENT_STATUSES.has(answer.status));
  }
  const grades = GradesSchema.safeParse(answer.data);
  if (!grades.success) {
    // The reader is told what to do; which fields are wrong is for developers.
    throw new OutdatedSiteError("Сайт обновился, а эта вкладка открыта на старой версии", {
      cause: grades.error,
    });
  }
  return grades.data;
};

const GRADES = "grades";

/** Marks of everybody but this student: they have left, here or in another tab. */
export const gradesOfOthers = (student: Student | undefined): QueryFilters => ({
  predicate: ({ queryKey }) => {
    const [scope, name, group] = queryKey;
    return scope === GRADES && (name !== student?.name || group !== student?.group);
  },
});

/** The sheets are read hourly: within a visit the answer is asked for again only after a while. */
export const gradesQuery = (student: Student) =>
  queryOptions({
    queryFn: async () => await fetchGrades(student),
    queryKey: [GRADES, student.name, student.group],
    refetchOnWindowFocus: false,
    retry: false,
    staleTime: 10 * 60_000,
    throwOnError: false,
  });
