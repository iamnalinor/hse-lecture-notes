import type { Group, Problems } from "../aiya/source";

import { type ElementMark, exact, type MarkCase, type PartMark, type StudentMarks } from "./marks";

const MINUTE = 60_000;
const WEEK = 7 * 24 * 60 * MINUTE;
const PROBLEMS = 7;
const SOLVED: ReadonlySet<null | string> = new Set(["AC", "OK", "RJ"]);

/** Homework of the course in order; the due dates are on the page of the group (`Group.deadlines`). */
const CONTESTS = ["2401", "2402", "2403", "2404", "2405", "2406"] as const;

/** By this time every group had its first snapshot: what was solved in it was solved at an unknown moment. */
const OBSERVED_SINCE = Date.parse("2026-12-12T13:05:00Z");
/** A status reaches us with the page of contest.solutions (every 5 minutes) and our own poll (every 5 minutes). */
const DELAY = 10 * MINUTE;

/** When a problem was first seen solved; none for one that was solved before anything was seen. */
export type SolvedEvent = {
  readonly group_id: number;
  readonly contest_id: number;
  readonly student_name: string;
  readonly problem_id: number;
  /** When the page that had it solved was made. */
  readonly retrieved_at: number;
  /** When the page before that one was made; 0 without such a page, `null` when it was not recorded. */
  readonly previous_at: null | number;
};

/** A problem was solved after the first moment and not later than the second. */
type Interval = { readonly after: number; readonly by: number };
/** Solved in the first page there is. */
const UNKNOWN: Interval = { after: 0, by: OBSERVED_SINCE };

/** Share of a point for a solution by its delay, and how the site calls it. */
const ON_TIME = 1;
const WITHIN_A_WEEK = 0.75;
const LATER = 0.5;
const DELAYS = [
  { rate: ON_TIME, when: "Если сдал до дедлайна" },
  { rate: WITHIN_A_WEEK, when: "Если сдал со штрафом 0.75x" },
  { rate: LATER, when: "Если сдал со штрафом 0.5x" },
] as const;

/** Share of a point for a solution that passed the tests at this moment. */
function pointsAt(time: number, due: number): number {
  if (time <= due) {
    return ON_TIME;
  }
  return time <= due + WEEK ? WITHIN_A_WEEK : LATER;
}

const MOSCOW_OFFSET = 3 * 60 * MINUTE;

/** `2027-01-16T10:00:00+03:00`. */
const moscowIso = (time: number): string =>
  `${new Date(time + MOSCOW_OFFSET).toISOString().slice(0, 19)}+03:00`;

const taskKey = (...parts: readonly (number | string)[]) => parts.join("/");

/** «примеров а. -.» or «примеров а. .» for a student without a patronymic → «примеров а.», as `withInitials` gives. */
const initialsKey = (name: string): string => name.replaceAll("ё", "е").replace(/ [-.]+$/u, "");

const withKeys = (contests: Group["contests"]): Group["contests"] =>
  Object.fromEntries(
    Object.entries(contests).map(([id, students]) => [
      id,
      Object.fromEntries(
        Object.entries(students).map(([name, problems]) => [initialsKey(name), problems]),
      ),
    ]),
  );

/** Names that become the same key within one contest: different people, unlike two spellings in two contests. */
function sharedKeys(contests: Group["contests"]): ReadonlySet<string> {
  return new Set(
    Object.values(contests).flatMap((students) => {
      const keys = Object.keys(students).map((name) => initialsKey(name));
      return keys.filter((key, index) => keys.indexOf(key) !== index);
    }),
  );
}

function solvedTimes(events: readonly SolvedEvent[]): ReadonlyMap<string, Interval> {
  const times = new Map<string, Interval>();
  for (const event of events) {
    const key = taskKey(
      event.group_id,
      event.contest_id,
      initialsKey(event.student_name),
      event.problem_id,
    );
    const by = event.retrieved_at;
    // Some polls fail: the page before may be much older than the usual delay.
    const after = Math.min(event.previous_at ?? by, by - DELAY);
    // The name may have changed its spelling since: the first sight of the solution counts.
    if (by < (times.get(key)?.by ?? Infinity)) {
      times.set(key, { after, by });
    }
  }
  return times;
}

/** By `DELAYS`: what the problems give if those handed in at an unknown moment had this delay. */
type Points = {
  readonly byDelay: readonly number[];
  /** Whether some problem could have been handed in with this delay. */
  readonly isPossible: readonly boolean[];
};

const addUp = (all: readonly Points[]): Points => ({
  byDelay: DELAYS.map((_, at) => all.reduce((sum, { byDelay }) => sum + (byDelay[at] ?? 0), 0)),
  isPossible: DELAYS.map((_, at) => all.some(({ isPossible }) => isPossible[at] === true)),
});

type MarkRange = {
  readonly high: number;
  readonly low: number;
  readonly cases?: readonly MarkCase[];
};

/** The bounds, and what decides between them. */
function rangeOf({ byDelay, isPossible }: Points): MarkRange {
  const cases = DELAYS.flatMap(({ when }, at): MarkCase[] =>
    isPossible[at] === true ? [{ mark: byDelay[at] ?? 0, when }] : [],
  );
  const [high = 0, low = 0] = [byDelay.at(0), byDelay.at(-1)];
  return { high, low, ...(cases.length > 1 && { cases }) };
}

function contestPoints(
  problems: Problems,
  due: null | number,
  solvedIn: (problem: string) => Interval,
): Points {
  const solved = Object.entries(problems).filter(([, status]) => SOLVED.has(status));
  return addUp(
    solved.map(([problem]) => {
      const { after, by } = solvedIn(problem);
      const low = due === null ? LATER : pointsAt(by, due);
      // The solution came strictly after `after`: at a deadline itself the lower share already holds.
      const high = due === null ? ON_TIME : pointsAt(after + 1, due);
      return {
        byDelay: DELAYS.map(({ rate }) => Math.min(high, Math.max(low, rate))),
        // A problem with a known delay decides nothing.
        isPossible: DELAYS.map(({ rate }) => low < high && rate >= low && rate <= high),
      };
    }),
  );
}

function studentHomework(
  { contests, deadlines }: Pick<Group, "contests" | "deadlines">,
  student: {
    readonly name: string;
    readonly solvedIn: (contest: string, problem: string) => Interval;
  },
): ElementMark {
  const all: Points[] = [];
  const parts = CONTESTS.map((id, index): PartMark => {
    const due = deadlines?.[id] ?? null;
    const work = { name: `ДЗ-${index + 1}`, ...(due !== null && { deadline: moscowIso(due) }) };
    const problems = contests[id]?.[student.name];
    if (problems === undefined) {
      return work;
    }
    const points = contestPoints(problems, due, (problem) => student.solvedIn(id, problem));
    all.push(points);
    return { ...work, max: PROBLEMS, ...rangeOf(points) };
  });
  const total = addUp(all);
  const byDelay = total.byDelay.map((sum) => (sum * 10) / (PROBLEMS * CONTESTS.length));
  return { ...rangeOf({ ...total, byDelay }), parts };
}

/** Teachers set these by hand: accepted and rejected. */
const REVIEWED: ReadonlySet<null | string> = new Set(["OK", "RJ"]);

/**
A contest is defended as a whole, and only with this many solved problems. Fewer marks are a review of single problems:
in December 2026 almost half of the students with any marks in a contest had one to four.
*/
const DEFENSE_PROBLEMS = 5;

/**
A guess at the mark for defenses. The statuses show which contests were defended, but not the mark from 0 to 1 a teacher
gave: it is taken as 1, multiplied by the share of accepted problems. Rejected ones count as zeros.
*/
function guessDefense(contests: Group["contests"], name: string): ElementMark {
  let sum = 0;
  let defended = 0;
  const parts = CONTESTS.map((id, index): PartMark => {
    const work = `ДЗ-${index + 1}`;
    const statuses = Object.values(contests[id]?.[name] ?? {});
    if (statuses.filter((status) => REVIEWED.has(status)).length < DEFENSE_PROBLEMS) {
      return { name: work };
    }
    const share = statuses.filter((status) => status === "OK").length / PROBLEMS;
    sum += share;
    defended += 1;
    return { name: work, max: 1, ...exact(share) };
  });
  return {
    parts,
    ...(defended > 0 && { ...exact((sum / CONTESTS.length) * 10), guessed: true }),
  };
}

/**
Homework of every student from the statuses the Worker collects. A solution that was already there in the first
snapshot could be sent on time or late: its points are a range, and so is the mark.
*/
export function readHomework(
  groups: Readonly<Record<string, Group>>,
  events: readonly SolvedEvent[],
): StudentMarks[] {
  const times = solvedTimes(events);
  return Object.entries(groups).flatMap(([group, { contests: listed, deadlines }]) => {
    const contests = withKeys(listed);
    const shared = sharedKeys(listed);
    const names = new Set(CONTESTS.flatMap((id) => Object.keys(contests[id] ?? {})));
    return [...names].map((name) => ({
      group,
      marks: shared.has(name)
        ? null
        : {
            ДЗ: studentHomework(
              { contests, deadlines },
              {
                name,
                solvedIn: (contest, problem) =>
                  times.get(taskKey(group, contest, name, problem)) ?? UNKNOWN,
              },
            ),
            "Защита ДЗ": guessDefense(contests, name),
          },
      name,
    }));
  });
}
