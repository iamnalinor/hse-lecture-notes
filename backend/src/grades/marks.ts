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
  readonly marks: CourseMarks;
};

export function exact(value: number): Range {
  // The nudge: 1.005 * 100 is 100.49999999999999.
  const mark = Math.round(value * 100 + 1e-9) / 100;
  return { high: mark, low: mark };
}
