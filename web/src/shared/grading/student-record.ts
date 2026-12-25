import { z } from "zod";

import { type Student, StudentSchema } from "#web/domain/grades.ts";

export const STUDENT_KEY = "hse_grades_student";

/** `since` tells one remembering from another, even of the same student. Both go in one record: they are forgotten together. */
const RecordSchema = StudentSchema.extend({ since: z.string().default("0") });

/** The owner of what is kept while no student is remembered. */
export const NOBODY = "";

type Remembered = { readonly owner: string; readonly student: Student | undefined };

export const loadStudent = (): Remembered => {
  try {
    const raw = localStorage.getItem(STUDENT_KEY);
    if (raw !== null) {
      const { since, ...student } = RecordSchema.parse(JSON.parse(raw));
      return { owner: since, student };
    }
  } catch {
    // Private mode or a broken value: the student is asked again.
  }
  return { owner: NOBODY, student: undefined };
};

/** Gives the new owner; `undefined` when the storage refused and the next page will not know the student. */
export const writeStudent = (student: Student | undefined): string | undefined => {
  try {
    // First of all: a refused write must not leave the previous student.
    localStorage.removeItem(STUDENT_KEY);
    if (student === undefined) {
      return NOBODY;
    }
    const since = String(Date.now());
    localStorage.setItem(STUDENT_KEY, JSON.stringify({ ...student, since }));
    return since;
  } catch {
    return undefined;
  }
};
