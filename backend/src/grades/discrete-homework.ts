import { exact, type PartMark } from "./marks";
import { type Entry, type Head, readNumber } from "./sheet";
import { columnOf, type StoredPart, sum, type Tasks } from "./work-parts";

/** «1а», «1б», «2*» between the group and the penalty, then the sums. A row without a single problem has no mark. */
export function readDiscreteHomework(
  { headings }: Head,
  name: string,
): (entry: Entry) => readonly StoredPart[] {
  const from = columnOf(headings, /^Действительная группа$/iu) + 1;
  const to = columnOf(headings, /^Защита: штраф$/iu);
  const plainAt = columnOf(headings, /^Балл$/iu);
  const hardAt = columnOf(headings, /^Балл\*$/iu);
  const tasks = headings.slice(from, to).filter((heading) => heading !== "");
  const hard = tasks.filter((heading) => heading.includes("*")).length;
  const of = { hard, plain: tasks.length - hard };
  return ({ row }) => {
    if (row.slice(from, to).every((cell) => readNumber(cell) === null)) {
      return [{ name, of }];
    }
    const got = { hard: readNumber(row[hardAt]) ?? 0, plain: readNumber(row[plainAt]) ?? 0 };
    return [{ got, max: tasks.length, name, of, ...exact(got.plain + got.hard) }];
  };
}

/** 8 points of the element for the plain problems of all the works and 2 for the hard ones. */
export function weighDiscreteHomework(parts: readonly StoredPart[]): PartMark[] {
  const plain = sum(parts.map(({ of }) => of?.plain ?? 0));
  const hard = sum(parts.map(({ of }) => of?.hard ?? 0));
  const weigh = (tasks: Tasks): number =>
    (plain === 0 ? 0 : (8 * tasks.plain) / plain) + (hard === 0 ? 0 : (2 * tasks.hard) / hard);
  return parts.map(({ got, of, ...part }) => ({
    ...part,
    ...(of !== undefined && { worth: weigh(of) }),
    ...(got !== undefined && { earned: exact(weigh(got)) }),
  }));
}
