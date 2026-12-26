import type { Group, Problems } from "../aiya/source";

import { type ElementMark, exact, type PartMark, type StudentMarks } from "./marks";

const MINUTE = 60_000;
const WEEK = 7 * 24 * 60 * MINUTE;
const PROBLEMS = 7;
const SOLVED: ReadonlySet<null | string> = new Set(["AC", "OK", "RJ"]);

/** Homework of the course in order, with due dates, the same for every group (`context/courses/aiya.md`). */
const CONTESTS: readonly { readonly id: string; readonly due: null | number }[] = [
  { id: "2401", due: Date.parse("2026-12-12T10:00:00+03:00") },
  { id: "2402", due: Date.parse("2026-12-19T10:00:00+03:00") },
  { id: "2403", due: Date.parse("2027-01-16T10:00:00+03:00") },
  // Due dates of the third module are not announced yet.
  { id: "2404", due: null },
  { id: "2405", due: null },
  { id: "2406", due: null },
];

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
  readonly retrieved_at: number;
};

/** Share of a point for a solution that passed the tests at this moment. */
function pointsAt(time: number, due: number): number {
  if (time <= due) {
    return 1;
  }
  return time <= due + WEEK ? 0.75 : 0.5;
}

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

function solvedTimes(events: readonly SolvedEvent[]): ReadonlyMap<string, number> {
  return new Map(
    events.map((event) => [
      taskKey(event.group_id, event.contest_id, initialsKey(event.student_name), event.problem_id),
      event.retrieved_at,
    ]),
  );
}

type Points = { readonly low: number; readonly high: number };

function contestPoints(
  problems: Problems,
  due: null | number,
  seenAt: (problem: string) => number | undefined,
): Points {
  let low = 0;
  let high = 0;
  for (const [problem, status] of Object.entries(problems)) {
    if (!SOLVED.has(status)) {
      continue;
    }
    if (due === null) {
      low += 0.5;
      high += 1;
      continue;
    }
    const seen = seenAt(problem);
    low += pointsAt(seen ?? OBSERVED_SINCE, due);
    high += seen === undefined ? 1 : pointsAt(seen - DELAY, due);
  }
  return { high, low };
}

function studentHomework(
  contests: Group["contests"],
  now: number,
  student: {
    readonly name: string;
    readonly seenAt: (contest: string, problem: string) => number | undefined;
  },
): ElementMark {
  let low = 0;
  let high = 0;
  const parts = CONTESTS.map(({ due, id }, index): PartMark => {
    const name = `ДЗ-${index + 1}`;
    const problems = contests[id]?.[student.name];
    if (problems === undefined) {
      return { name };
    }
    const points = contestPoints(problems, due, (problem) => student.seenAt(id, problem));
    low += points.low;
    high += points.high;
    return { name, max: PROBLEMS, ...points };
  });
  const outOfTen = (points: number) =>
    Math.round((points / (PROBLEMS * CONTESTS.length)) * 1000) / 100;
  const isOpen = CONTESTS.some(({ due }) => due === null || now <= due + WEEK);
  return { high: outOfTen(high), low: outOfTen(low), parts, ...(isOpen && { open: true }) };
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
  const parts = CONTESTS.map(({ id }, index): PartMark => {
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
    ...(defended < CONTESTS.length && { open: true }),
  };
}

/**
Homework of every student from the statuses the Worker collects. A solution that was already there in the first
snapshot could be sent on time or late: its points are a range, and so is the mark.
*/
export function readHomework(
  groups: Readonly<Record<string, Group>>,
  events: readonly SolvedEvent[],
  now: number,
): StudentMarks[] {
  const times = solvedTimes(events);
  return Object.entries(groups).flatMap(([group, { contests: listed }]) => {
    const contests = withKeys(listed);
    const shared = sharedKeys(listed);
    const names = new Set(CONTESTS.flatMap(({ id }) => Object.keys(contests[id] ?? {})));
    return [...names].map((name) => ({
      group,
      marks: shared.has(name)
        ? null
        : {
            ДЗ: studentHomework(contests, now, {
              name,
              seenAt: (contest, problem) => times.get(taskKey(group, contest, name, problem)),
            }),
            "Защита ДЗ": guessDefense(contests, name),
          },
      name,
    }));
  });
}
