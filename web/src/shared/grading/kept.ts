import { useSyncExternalStore } from "react";
import { z } from "zod";

import type { Marks } from "#web/domain/pud-calculator.ts";

import { createListeners } from "#web/shared/listeners.ts";
import { readScreen, writeScreen } from "#web/shared/offline/site-reload.ts";

import { loadStudent } from "./student-record.ts";

/** What is typed in the calculators, remembered by the browser, and the semester picked for a course in this visit. */

export const CALCULATORS_KEY = "hse_grades_calculators";

const MarksSchema = z.record(z.string(), z.number());
const CourseSchema = z.object({
  /** By semester (`stageKey`), then by `markKey`. */
  marks: z.record(z.string(), MarksSchema),
  /** The semesters whose optional exam the reader goes to. */
  withExam: z.array(z.string()),
});
type Course = z.infer<typeof CourseSchema>;
type Courses = Readonly<Partial<Record<string, Course>>>;
const NO_COURSE: Course = { marks: {}, withExam: [] };

/** One record with its owner: marks of one student are never taken for another's. */
const RecordSchema = z.object({ courses: z.record(z.string(), CourseSchema), owner: z.string() });

const load = (owner: string | undefined): Courses => {
  try {
    const raw = localStorage.getItem(CALCULATORS_KEY) ?? "";
    const record = RecordSchema.parse(JSON.parse(raw));
    return record.owner === owner ? record.courses : {};
  } catch {
    // Nothing is kept, private mode or a broken value.
    return {};
  }
};

const { emit, subscribe } = createListeners();

const createState = () => {
  const { owner } = loadStudent();
  return { courses: load(owner), generation: 0, owner };
};
/** The owner is `undefined` when the storage refused the student: then nothing outlives the page. */
const state: { courses: Courses; generation: number; owner: string | undefined } = createState();

/** Another tab may have changed the student a moment ago: its record is not ours to overwrite. */
const isOwnerKnown = (): boolean =>
  state.owner !== undefined && state.owner === loadStudent().owner;

const save = (): void => {
  if (!isOwnerKnown()) {
    return;
  }
  try {
    localStorage.setItem(
      CALCULATORS_KEY,
      JSON.stringify({ courses: state.courses, owner: state.owner }),
    );
  } catch {
    // The pages of this visit still have the values in memory.
  }
};

const courseOf = (id: string): Course => state.courses[id] ?? NO_COURSE;

const change = (id: string, part: Partial<Course>): void => {
  state.courses = { ...state.courses, [id]: { ...courseOf(id), ...part } };
  save();
  emit();
};

/** The published page has nothing kept: it is read after the hydration. */
const useCourse = (id: string): Course =>
  useSyncExternalStore(
    subscribe,
    () => courseOf(id),
    () => NO_COURSE,
  );

/** Not remembered for longer than a visit: in spring a course must not open at the autumn semester. */
const SEMESTER = "pud_semester:";
const semesters = new Map<string, string | undefined>();
const readSemester = (id: string): string | undefined => {
  if (!semesters.has(id)) {
    semesters.set(id, readScreen(SEMESTER + id, z.string()));
  }
  return semesters.get(id);
};
const pickSemester = (id: string, semester: string | undefined): void => {
  semesters.set(id, semester);
  writeScreen(SEMESTER + id, semester);
};

type Pick = Readonly<{ semester?: string | undefined; withExam: readonly string[] }>;

export const useKeptPick = (id: string): readonly [Pick, (next: Pick) => void] => {
  const { withExam } = useCourse(id);
  const semester = useSyncExternalStore(
    subscribe,
    () => readSemester(id),
    () => undefined,
  );
  return [
    { semester, withExam },
    (next) => {
      pickSemester(id, next.semester);
      change(id, { withExam: [...next.withExam] });
    },
  ];
};

type MarksByStage = Readonly<Record<string, Marks>>;

export const useKeptMarks = (id: string): readonly [MarksByStage, (next: MarksByStage) => void] => [
  useCourse(id).marks,
  (next) => {
    change(id, { marks: CourseSchema.shape.marks.parse(next) });
  },
];

/** The calculator of the course opens at this semester with these marks. Other semesters stay as they were. */
export const fillCalculator = (
  id: string,
  {
    isExamTaken,
    marks,
    stage,
  }: { readonly isExamTaken: boolean; readonly marks: Marks; readonly stage: string },
): void => {
  const kept = courseOf(id);
  const others = kept.withExam.filter((other) => other !== stage);
  pickSemester(id, stage);
  change(id, {
    marks: CourseSchema.shape.marks.parse({ ...kept.marks, [stage]: marks }),
    withExam: isExamTaken ? [...others, stage] : others,
  });
};

/** Another student must not see the marks of the previous one. */
export const forgetCalculators = (owner: string | undefined): void => {
  state.generation += 1;
  state.owner = owner;
  state.courses = {};
  for (const id of semesters.keys()) {
    pickSemester(id, undefined);
  }
  try {
    localStorage.removeItem(CALCULATORS_KEY);
  } catch {
    // Nothing could be kept either.
  }
  emit();
};

/** What was typed before the student introduced themselves is theirs. */
export const giveCalculators = (owner: string | undefined): void => {
  state.owner = owner;
  save();
};

/** Another tab has changed the student or the marks. */
export const reloadCalculators = (): void => {
  const { owner } = loadStudent();
  if (owner !== state.owner) {
    state.generation += 1;
    state.owner = owner;
  }
  state.courses = load(owner);
  emit();
};

/** Changes when the calculators are forgotten: what is being typed goes too. */
export const useKeptGeneration = (): number =>
  useSyncExternalStore(
    subscribe,
    () => state.generation,
    () => 0,
  );
