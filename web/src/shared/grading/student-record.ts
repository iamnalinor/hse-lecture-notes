import { z } from "zod";

import { type Grades, GradesSchema, type Student, StudentSchema } from "#web/domain/grades.ts";

export const STUDENT_KEY = "hse_grades_student";
const GRADES_KEY = "hse_grades_marks";

/** `since` tells one remembering from another, even of the same student. Both go in one record: they are forgotten together. */
const RecordSchema = StudentSchema.extend({ since: z.string().default("0") });

/** The owner of what is kept while no student is remembered. */
const NOBODY = "";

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
    localStorage.removeItem(GRADES_KEY);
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

/** The marks as they were last seen, with the remembering of the student they belong to. */
const KeptSchema = z.object({ grades: GradesSchema, owner: z.string() });

const ownerOf = ({ group, name }: Student): string | undefined => {
  const { owner, student } = loadStudent();
  return student?.name === name && student.group === group ? owner : undefined;
};

export const loadGrades = (student: Student): Grades | undefined => {
  try {
    const { grades, owner } = KeptSchema.parse(JSON.parse(localStorage.getItem(GRADES_KEY) ?? ""));
    return owner === ownerOf(student) ? grades : undefined;
  } catch {
    // Nothing is kept, private mode or marks of an older version of the site.
    return undefined;
  }
};

/** Another tab may have changed the student a moment ago: then the marks are not kept. */
export const keepGrades = (student: Student, grades: Grades): void => {
  const owner = ownerOf(student);
  if (owner === undefined) {
    return;
  }
  try {
    localStorage.setItem(GRADES_KEY, JSON.stringify({ grades, owner }));
  } catch {
    // Private mode or no room: the next page loads them again.
  }
};
