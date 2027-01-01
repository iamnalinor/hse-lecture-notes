/** A mark, or points out of `max`. It is approximate when the bounds differ. */
export type Range = { readonly low: number; readonly high: number };

/** One of the marks a range stands for, and what it depends on: «Если сдал до дедлайна» → 7. */
export type MarkCase = { readonly when: string; readonly mark: number };

/** One work inside an element. Without bounds there is no mark yet, which is not a zero. */
export type PartMark = Partial<Range> & {
  readonly name: string;
  readonly max?: number;
  readonly cases?: readonly MarkCase[];
  /**
  What the work gives to the element and what it can give at most, in points of the element (out of 10). Without
  them the element is the average of its works.
  */
  readonly earned?: Range;
  readonly worth?: number;
  /** When it is due, in Moscow time: «2027-01-16T10:00:00+03:00». Agents read it, the site does not show it yet. */
  readonly deadline?: string;
};

/** An element of a syllabus, out of 10. */
export type ElementMark = Partial<Range> & {
  readonly parts?: readonly PartMark[];
  readonly cases?: readonly MarkCase[];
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

/** Never rounded, as any mark here: three marks of 6.4999 taken as 6.5 would promise a better grade. */
export function exact(value: number): Range {
  return { high: value, low: value };
}
