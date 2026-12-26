import { type ElementMark, exact, type MarkCase, type PartMark, type Range } from "./marks";
import { type Entry, type Head, readNumber, SheetLayoutError } from "./sheet";
import { columnOf, type StoredPart, sum } from "./work-parts";

const MODULES = 2;
const TOP = 10;
/** The teacher takes this share of the problems handed in late. */
const LATE = 0.7;
export const BONUS = "Бонусы";

/** A module in the teacher's sheet: for every homework the solved problems, on time and late, and the bonuses. */
export function readSeminars(
  { headings, rows }: Head,
  entries: readonly Entry[],
  module: number,
): (entry: Entry) => readonly StoredPart[] {
  const works = headings
    .map((heading, at) => ({ at, number: /^ДЗ ?-?(\d+)$/iu.exec(heading)?.[1] }))
    .filter(({ number }) => number !== undefined)
    .map(({ at, number }) => {
      // The lowest row of headings: the columns of a homework stand under its merged name.
      const own = (rows[0] ?? []).slice(at, at + 3);
      const onTime = at + columnOf(own, /^Число задач$/iu);
      const late = at + columnOf(own, /^Сдано позже$/iu);
      const best = Math.max(0, ...entries.map(({ row }) => readNumber(row[onTime]) ?? 0));
      return { best, late, name: `ДЗ-${number}`, onTime };
    })
    // No marks at all: the sheet does not count the homework yet.
    .filter(({ best }) => best > 0);
  const bonuses = headings.flatMap((heading, at) => (/^Бонус за /iu.test(heading) ? at : []));
  return ({ row }) => [
    ...works.map(({ best, late, name, onTime }): StoredPart => {
      const solved = [readNumber(row[onTime]), readNumber(row[late])];
      const points = exact((solved[0] ?? 0) + (solved[1] ?? 0) * LATE);
      const work = { best, module, points };
      return solved.every((count) => count === null)
        ? { name, work }
        : { max: best, name, work, ...points };
    }),
    {
      name: BONUS,
      work: {
        best: 0,
        module,
        points: exact(sum(bonuses.map((at) => readNumber(row[at]) ?? 0))),
      },
    },
  ];
}

export type Submissions = {
  readonly name: string;
  readonly module: number;
  /** Three at night before the seminar; absent when it was not announced. */
  readonly due?: string;
};

const pad = (digits: string): string => digits.padStart(2, "0");

/** «24.11.2026 19:44:58», Moscow time. */
function readTime(cell = ""): number {
  const [, day = "", month = "", year = "", hour = "", rest = ""] =
    /^(\d{1,2})\.(\d{1,2})\.(\d{4}) (\d{1,2}):(\d\d:\d\d)$/u.exec(cell) ?? [];
  return Date.parse(`${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${rest}+03:00`);
}

type Sent = {
  readonly isLate: boolean;
  readonly claimed: readonly number[];
  /** Extra problems («23.2 а)*»): a bonus on top of the homework. */
  readonly extra: readonly number[];
  readonly mark: null | number;
};

/** Everything the student says is solved is accepted, or nothing is. */
function uncheckedPoints(sent: readonly Sent[]): Range {
  const rates = new Map<number, number>();
  for (const { claimed, isLate } of sent) {
    for (const task of claimed) {
      rates.set(task, Math.max(rates.get(task) ?? 0, isLate ? LATE : 1));
    }
  }
  return { high: sum(rates.values().toArray()), low: 0 };
}

/** A homework may be sent in pieces, or sent again: a problem in several answers counts once. */
function checkedPoints(sent: readonly Sent[]): number {
  const points = sent.map(({ isLate, mark }) => (mark ?? 0) * (isLate ? LATE : 1));
  const claims = sent.flatMap(({ claimed, extra }) => [...claimed, ...extra]);
  const repeated = claims.length - new Set(claims).size;
  return Math.max(...points, sum(points) - repeated);
}

/** The points already given, and with them everything that still waits for the teacher. */
function pointsOf(sent: readonly Sent[]): Range {
  const checked = sent.filter(({ mark }) => mark !== null);
  if (checked.length === 0) {
    return uncheckedPoints(sent);
  }
  const low = checkedPoints(checked);
  const waiting = uncheckedPoints(sent.filter(({ mark }) => mark === null)).high;
  // A problem sent again counts once.
  return { high: Math.max(low, Math.min(low + waiting, uncheckedPoints(sent).high)), low };
}

/** The best result handed in on time; all the problems while some of those are still being checked. */
function bestOf(all: readonly Sent[], tasks: number): number {
  const marks = all.filter(({ isLate }) => !isLate).map(({ mark }) => mark);
  return marks.includes(null) ? tasks : Math.max(0, ...marks.map((mark) => mark ?? 0));
}

const UNCHECKED = {
  all: "Если все зачтут",
  none: "Если ничего не зачтут",
  noMore: "Если больше ничего не зачтут",
} as const;

/** Reads an answer of the form: when, which problems and, once it is checked, the points. */
function answerReader(headings: readonly string[], due?: string) {
  const timeAt = columnOf(headings, /^Отметка времени$/iu);
  const markAt = headings.findIndex((heading) => /^Число баллов/iu.test(heading));
  const problems = headings.flatMap((heading, at) => (/^(?:№|Задача)/iu.test(heading) ? at : []));
  const isExtra = (at: number): boolean => headings[at]?.includes("*") === true;
  const dueAt = due === undefined ? Infinity : Date.parse(due);
  const read = ({ row }: Entry): Sent => {
    const points = readNumber(row[markAt]) ?? 0;
    const solved = problems.filter((at) => (row[at] ?? "") !== "");
    return {
      claimed: solved.filter((at) => !isExtra(at)),
      extra: solved.filter((at) => isExtra(at)),
      isLate: readTime(row[timeAt]) > dueAt,
      // A formula shows a zero until the first problem is checked.
      mark: points === 0 ? null : points,
    };
  };
  return { read, tasks: problems.filter((at) => !isExtra(at)).length };
}

function casesOf({ high, low }: Range): MarkCase[] {
  return [
    { mark: high, when: UNCHECKED.all },
    { mark: low, when: low > 0 ? UNCHECKED.noMore : UNCHECKED.none },
  ];
}

/** The homework the teacher's sheet does not have yet, from the answers of the form it is sent with. */
export function readSubmissions(
  { headings }: Head,
  entries: readonly Entry[],
  { due, module, name }: Submissions,
): (entry: Entry) => readonly StoredPart[] {
  const { read, tasks } = answerReader(headings, due);
  if (tasks === 0) {
    throw new SheetLayoutError("no problems");
  }
  const byName = new Map<string, Sent[]>();
  for (const entry of entries) {
    byName.set(entry.name, [...(byName.get(entry.name) ?? []), read(entry)]);
  }
  const best = bestOf(byName.values().toArray().flat(), tasks);
  if (best === 0) {
    // Nobody handed it in on time: the teacher's sheet does not count such homework.
    return () => [];
  }
  return ({ name: student }) => {
    const sent = byName.get(student);
    if (sent === undefined) {
      return [{ name, work: { best, isNew: true, module, points: exact(0) } }];
    }
    const points = pointsOf(sent);
    const work = { best, isNew: true, module, points } as const;
    const cases = points.low < points.high && { cases: casesOf(points) };
    return [{ max: best, name, work, ...points, ...cases }];
  };
}

/** Points of the element for a point of a homework of the module. */
const scaleOf = (works: readonly StoredPart[]): number => {
  const total = sum(works.map(({ work }) => work?.best ?? 0));
  return total === 0 ? 0 : TOP / total / MODULES;
};

const scaled = ({ high, low }: Range, by: number): Range => ({ high: high * by, low: low * by });
const addRanges = (all: readonly Range[]): Range => ({
  high: sum(all.map(({ high }) => high)),
  low: sum(all.map(({ low }) => low)),
});

type Weighed = { readonly parts: readonly PartMark[]; readonly bonus: Range };

/** 10 × solved / the sum of the best results of the group, plus bonuses, 10 at most. */
function weighModule(stored: readonly StoredPart[]): Weighed {
  const homework = stored.filter(({ name }) => name !== BONUS);
  const scale = scaleOf(homework);
  const parts = homework.map(({ work, ...part }) => ({
    ...part,
    ...(work !== undefined && { worth: work.best * scale }),
    ...(work !== undefined && part.low !== undefined && { earned: scaled(work.points, scale) }),
  }));
  const earned = addRanges(parts.flatMap((part) => part.earned ?? []));
  const added = (stored.find(({ name }) => name === BONUS)?.work?.points.low ?? 0) / MODULES;
  const cut = (points: number): number => Math.min(added, Math.max(0, TOP / MODULES - points));
  return { bonus: { high: cut(earned.high), low: cut(earned.low) }, parts };
}

/** As the teacher rounds the mean of the modules, without the noise of binary fractions. */
const rounded = (mark: number): number => Math.floor(mark + 0.5 + 1e-9);

/** The mark once the new homework is in the teacher's sheet too. */
function withNewHomework(now: number | undefined, { high, low }: Range): ElementMark {
  const cases: MarkCase[] = [
    ...(now === undefined ? [] : [{ mark: now, when: "Сейчас в ведомости" }]),
    ...(low === high
      ? [{ mark: low, when: "С новыми ДЗ" }]
      : [
          { mark: high, when: "Если непроверенные ДЗ зачтут" },
          { mark: low, when: "Если не зачтут" },
        ]),
  ];
  return { high, low, ...(new Set(cases.map(({ mark }) => mark)).size > 1 && { cases }) };
}

/** The element is the mean of two modules, rounded; a homework that is not in the teacher's sheet yet is counted in. */
export function weighAlgebraHomework(
  mark: ElementMark | undefined,
  stored: readonly StoredPart[],
): ElementMark {
  // The teacher's sheet has it already: the answers of the form tell nothing new.
  const settled = new Set(
    stored.filter(({ work }) => work?.isNew !== true).map(({ name }) => name),
  );
  const works = stored.filter(({ name, work }) => work?.isNew !== true || !settled.has(name));
  const modules = Array.from({ length: MODULES }, (_, at) =>
    weighModule(works.filter(({ work }) => work?.module === at + 1)),
  );
  const bonus = addRanges(modules.map((item) => item.bonus));
  const parts = modules.flatMap((item) => item.parts);
  const whole = addRanges([bonus, ...parts.flatMap(({ earned }) => earned ?? [])]);
  const hasNew = works.some(({ work }) => work?.isNew === true);
  const range = { high: rounded(whole.high), low: rounded(whole.low) };
  return {
    ...(hasNew ? withNewHomework(mark?.low, range) : mark),
    parts: [...parts, { earned: bonus, name: BONUS, ...bonus }],
  };
}
