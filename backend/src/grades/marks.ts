/** A mark, or points out of `max`. It is approximate when the bounds differ. */
type Range = { readonly low: number; readonly high: number };

/** One work inside an element. Without bounds there is no mark yet, which is not a zero. */
export type PartMark =
  | (Range & { readonly name: string; readonly max: number })
  | { readonly name: string };

/** An element of a syllabus, out of 10. */
export type ElementMark = Partial<Range> & {
  readonly parts?: readonly PartMark[];
  /** The works are still going on: the mark counts them as zeros and can only grow. */
  readonly open?: true;
  /** Nobody publishes this mark: it is our guess, and the site must say so next to the number. */
  readonly guessed?: true;
};

/** Keyed by the names of the elements in `content/pud/<course>.yaml`. */
export type CourseMarks = Record<string, ElementMark>;

export type StudentMarks = {
  readonly name: string;
  readonly group: null | string;
  /** `null` when the source lists several people under this name: nobody can tell whose marks are whose. */
  readonly marks: CourseMarks | null;
};

/** One entry for a name and a group. The marks of full namesakes are dropped, but not the fact that there are several. */
export function mergeNamesakes(students: readonly StudentMarks[]): StudentMarks[] {
  const merged = new Map<string, StudentMarks>();
  for (const student of students) {
    const key = `${student.name}/${student.group ?? ""}`;
    merged.set(key, merged.has(key) ? { ...student, marks: null } : student);
  }
  return merged.values().toArray();
}

/** Not rounded to what is shown: three marks of 6.495 taken as 6.5 would promise a better grade. */
export function exact(value: number): Range {
  const mark = Math.round(value * 1e6) / 1e6;
  return { high: mark, low: mark };
}
