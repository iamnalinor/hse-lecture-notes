import { type ElementMark, exact, type MarkCase, type PartMark, type Range } from "./marks";
import { type Entry, type Head, readNumber, SheetLayoutError } from "./sheet";
import { columnOf, type StoredPart, sum } from "./work-parts";

const MODULES = 2;
const TOP = 10;
/** The teacher takes this share of the problems handed in late. */
const LATE = 0.7;
/** The formula of the first semester counts the homework up to this one. */
const LAST_HOMEWORK = 14;
export const BONUS = "Бонусы";

/** A module in the teacher's sheet: for every homework the solved problems, on time and late, and the bonuses. */
export function readSeminars(
  { headings, rows }: Head,
  entries: readonly Entry[],
  module: number,
): (entry: Entry) => readonly StoredPart[] {
  const works = headings
    .map((heading, at) => ({ at, number: /^ДЗ ?-?(\d+)$/iu.exec(heading)?.[1] }))
    .filter(({ number }) => number !== undefined && Number(number) <= LAST_HOMEWORK)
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
  /** Three at night before the seminar. */
  readonly due: string;
};

const pad = (digits: string): string => digits.padStart(2, "0");

/** «24.11.2026 19:44:58», Moscow time. */
function readTime(cell = ""): number {
  const [, day = "", month = "", year = "", hour = "", rest = ""] =
    /^(\d{1,2})\.(\d{1,2})\.(\d{4}) (\d{1,2}):(\d\d:\d\d)$/u.exec(cell) ?? [];
  const time = Date.parse(`${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${rest}+03:00`);
  if (Number.isNaN(time)) {
    // Nobody can tell whether such an answer is late.
    throw new SheetLayoutError("time of an answer");
  }
  return time;
}

type Sent = {
  readonly isLate: boolean;
  readonly claimed: readonly number[];
  /** Extra problems («23.2 а)*»): a bonus on top of the homework. */
  readonly extra: readonly number[];
  readonly mark: null | number;
};

const rateOf = ({ isLate }: Sent): number => (isLate ? LATE : 1);

/** A point for every problem: one sent again counts once, at its best rate. */
function pointsForAll(
  answers: readonly { readonly rate: number; readonly tasks: readonly number[] }[],
) {
  const rates = new Map<number, number>();
  for (const { rate, tasks } of answers) {
    for (const task of tasks) {
      rates.set(task, Math.max(rates.get(task) ?? 0, rate));
    }
  }
  return sum(rates.values().toArray());
}

const claimedIn = (sent: readonly Sent[]) =>
  sent.map((answer) => ({ rate: rateOf(answer), tasks: answer.claimed }));
const solvedIn = (sent: readonly Sent[]) =>
  sent.map((answer) => ({
    rate: rateOf(answer),
    tasks: [...answer.claimed, ...answer.extra],
  }));

/** The least the answers give together when the first of them counts in full. */
function leastPoints([first, ...others]: readonly Sent[]): number {
  if (first === undefined) {
    return 0;
  }
  const seen = new Set([...first.claimed, ...first.extra]);
  let points = (first.mark ?? 0) * rateOf(first);
  for (const answer of others) {
    const tasks = [...answer.claimed, ...answer.extra];
    // The points may be for the problems sent before; only what is over them is surely new.
    const repeated = tasks.filter((task) => seen.has(task)).length;
    points += Math.max(0, (answer.mark ?? 0) - repeated) * rateOf(answer);
    for (const task of tasks) {
      seen.add(task);
    }
  }
  return points;
}

/**
A homework may be sent in pieces, or sent again. The teacher writes only the points of an answer, not which problems
they are for: when the answers repeat a problem and not everything is accepted, the sum is known up to a range.
*/
function checkedPoints(sent: readonly Sent[]): Range {
  const orders = sent.map((first) => [first, ...sent.filter((answer) => answer !== first)]);
  const low = Math.max(0, ...orders.map((order) => leastPoints(order)));
  const all = sum(sent.map((answer) => (answer.mark ?? 0) * rateOf(answer)));
  const most = pointsForAll(solvedIn(sent));
  return { high: Math.max(low, Math.min(all, most)), low };
}

/** The points already given, and with them everything that still waits for the teacher. */
function pointsOf(sent: readonly Sent[]): Range {
  const checked = sent.filter(({ mark }) => mark !== null);
  const waiting = sent.filter(({ mark }) => mark === null);
  const { high, low } = checkedPoints(checked);
  // Extra problems are a bonus: they are not promised before they are checked.
  const claimed = claimedIn(waiting);
  const most = pointsForAll([...claimed, ...solvedIn(checked)]);
  const all = high + pointsForAll(claimed);
  return { high: Math.max(high, Math.min(all, most)), low };
}

/** The best result handed in on time; all the problems while some of those are still being checked. */
function bestOf(students: readonly (readonly Sent[])[], tasks: number): number {
  const onTime = students.map((sent) => sent.filter(({ isLate }) => !isLate));
  const best = Math.max(0, ...onTime.map((sent) => pointsOf(sent).high));
  const isWaiting = onTime.some((sent) => sent.some(({ mark }) => mark === null));
  return isWaiting ? Math.max(tasks, best) : best;
}

const UNCHECKED = {
  all: "Если все зачтут",
  none: "Если ничего не зачтут",
  noMore: "Если больше ничего не зачтут",
} as const;

/** Reads an answer of the form: when, which problems and, once it is checked, the points. */
function answerReader(headings: readonly string[], due: string) {
  const timeAt = columnOf(headings, /^Отметка времени$/iu);
  const markAt = headings.findIndex((heading) => /^Число баллов/iu.test(heading));
  const problems = headings.flatMap((heading, at) => (/^(?:№|Задача)/iu.test(heading) ? at : []));
  const isExtra = (at: number): boolean => headings[at]?.includes("*") === true;
  const dueAt = Date.parse(due);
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

function casesOf(sent: readonly Sent[], { high, low }: Range): MarkCase[] {
  if (sent.every(({ mark }) => mark !== null)) {
    return [
      { mark: high, when: "Если зачли разные задачи" },
      { mark: low, when: "Если зачли одни и те же" },
    ];
  }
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
  const best = bestOf(byName.values().toArray(), tasks);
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
    const cases = points.low < points.high && { cases: casesOf(sent, points) };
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

type Weighed = {
  readonly bonus: Range;
  readonly parts: readonly PartMark[];
  /** Points of the module for the element. */
  readonly total: Range;
};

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
  const top = TOP / MODULES;
  const cut = (points: number): number => Math.min(added, Math.max(0, top - points));
  // With more points for the homework there may be less room for the bonus.
  const bonus = [cut(earned.high), cut(earned.low)];
  return {
    bonus: { high: Math.max(...bonus), low: Math.min(...bonus) },
    parts,
    total: { high: Math.min(top, earned.high + added), low: Math.min(top, earned.low + added) },
  };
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
  const whole = addRanges(modules.map(({ total }) => total));
  const hasNew = works.some(({ work }) => work?.isNew === true);
  const range = { high: rounded(whole.high), low: rounded(whole.low) };
  return {
    ...(hasNew ? withNewHomework(mark?.low, range) : mark),
    parts: [...parts, { earned: bonus, name: BONUS, ...bonus }],
  };
}
