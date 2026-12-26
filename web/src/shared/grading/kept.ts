import { useSyncExternalStore } from "react";
import { z } from "zod";

import { type Marks, withMark } from "#web/domain/pud-calculator.ts";
import { createListeners } from "#web/shared/listeners.ts";
import { forgetScreen, readScreen, writeScreen } from "#web/shared/offline/site-reload.ts";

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
  return { courses: load(owner), owner };
};
type State = {
  courses: Courses;
  /** The storage has no room for the last change: what it holds is older than `courses`. */
  isAhead: boolean;
  /** `undefined` when the storage refused the student: then nothing outlives the page. */
  owner: string | undefined;
};
const state: State = { ...createState(), isAhead: false };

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
    state.isAhead = false;
  } catch {
    // The pages of this visit still have the values in memory.
    state.isAhead = true;
  }
};

const courseOf = (id: string): Course => state.courses[id] ?? NO_COURSE;

const change = (id: string, update: (kept: Course) => Partial<Course>): void => {
  // A tab kept by the browser for «Назад» hears nothing of the marks set elsewhere: the change is made to what is stored now.
  const isStored = isOwnerKnown() && !state.isAhead;
  const courses = { ...state.courses, ...(isStored && load(state.owner)) };
  const kept = courses[id] ?? NO_COURSE;
  state.courses = { ...courses, [id]: { ...kept, ...update(kept) } };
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
const forgetSemesters = (): void => {
  semesters.clear();
  forgetScreen(SEMESTER);
};

const takeExam = (withExam: readonly string[], stage: string, isTaken: boolean): string[] => {
  const others = withExam.filter((other) => other !== stage);
  return isTaken ? [...others, stage] : others;
};

type KeptPick = Readonly<{
  pickSemester: (semester: string | undefined) => void;
  semester: string | undefined;
  setIsExamTaken: (stage: string, isTaken: boolean) => void;
  withExam: readonly string[];
}>;

export const useKeptPick = (id: string): KeptPick => {
  const { withExam } = useCourse(id);
  const semester = useSyncExternalStore(
    subscribe,
    () => readSemester(id),
    () => undefined,
  );
  return {
    pickSemester: (next) => {
      pickSemester(id, next);
      emit();
    },
    semester,
    setIsExamTaken: (stage, isTaken) => {
      change(id, (kept) => ({ withExam: takeExam(kept.withExam, stage, isTaken) }));
    },
    withExam,
  };
};

type MarksByStage = Readonly<Record<string, Marks>>;

type SetMark = (stage: string, key: string, mark: number | undefined) => void;

const withStage = (kept: Course, stage: string, marks: Marks): Course["marks"] => ({
  ...kept.marks,
  [stage]: MarksSchema.parse(marks),
});

export const useKeptMarks = (id: string): readonly [MarksByStage, SetMark] => [
  useCourse(id).marks,
  (stage, key, mark) => {
    change(id, (kept) => ({
      marks: withStage(kept, stage, withMark(kept.marks[stage] ?? {}, key, mark)),
    }));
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
  pickSemester(id, stage);
  change(id, (kept) => ({
    marks: withStage(kept, stage, marks),
    withExam: takeExam(kept.withExam, stage, isExamTaken),
  }));
};

/** Another student must not see the marks of the previous one. */
export const forgetCalculators = (owner: string | undefined): void => {
  state.owner = owner;
  state.courses = {};
  state.isAhead = false;
  forgetSemesters();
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
    forgetSemesters();
  }
  state.owner = owner;
  state.courses = load(owner);
  state.isAhead = false;
  emit();
};

/**
The page is back from the back-forward cache, where it heard nothing of other tabs. What only this page knows stays: the
student the storage refused, unless another tab has remembered one, and the marks it had no room for.
*/
export const isChangedElsewhere = (): boolean => {
  const { owner, student } = loadStudent();
  return state.owner === undefined
    ? student !== undefined
    : owner !== state.owner || !state.isAhead;
};
