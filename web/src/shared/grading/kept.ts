import { useSyncExternalStore } from "react";
import { z } from "zod";

import type { Marks } from "#web/domain/pud-calculator.ts";

import { createListeners } from "#web/shared/listeners.ts";
import { forgetScreen, readScreen, writeScreen } from "#web/shared/offline/site-reload.ts";

/** What is picked and typed for a course, kept between its pages until the site is loaded again. */

const PickSchema = z.object({
  semester: z.string().optional(),
  /** The semesters whose optional exam the reader goes to. */
  withExam: z.array(z.string()),
});
type Pick = z.infer<typeof PickSchema>;
const NO_PICK: Pick = { withExam: [] };

/** By semester (`stageKey`), then by `markKey`. */
const MarksSchema = z.record(z.string(), z.record(z.string(), z.number()));
type MarksByStage = Readonly<Record<string, Marks>>;
const NO_MARKS: MarksByStage = {};

/**
Changes with the student. After a reload the kept values are taken only if they were written under the same mark:
another tab may have changed the student meanwhile.
*/
const OWNER_KEY = "hse_grades_owner";
const OWNER = "pud_owner";

const loadOwner = (): string => {
  try {
    return localStorage.getItem(OWNER_KEY) ?? "";
  } catch {
    // Private mode: no other tab can change the student either.
    return "";
  }
};
const visit = { owner: loadOwner() };

const { emit, subscribe } = createListeners();

/** The storage may refuse to write: the pages of one visit pass the values through memory. */
const createKept = <T>(prefix: string, schema: z.ZodType<T>, empty: T) => {
  const memory = new Map<string, T>();
  const read = (id: string): T => {
    const known = memory.get(id);
    if (known !== undefined) {
      return known;
    }
    const kept = readScreen(prefix + id, schema) ?? empty;
    memory.set(id, kept);
    return kept;
  };
  const write = (id: string, next: T): void => {
    memory.set(id, next);
    writeScreen(OWNER, visit.owner);
    writeScreen(prefix + id, next);
    emit();
  };
  /** The published page has nothing kept: it is read after the hydration. */
  const useKept = (id: string): readonly [T, (next: T) => void] => [
    useSyncExternalStore(
      subscribe,
      () => read(id),
      () => empty,
    ),
    (next) => {
      write(id, next);
    },
  ];
  const forget = (): void => {
    memory.clear();
    // Also what this visit never read: the courses are not known here.
    forgetScreen((name) => name.startsWith(prefix));
  };
  return { forget, read, useKept, write };
};

const picks = createKept("pud_stage:", PickSchema, NO_PICK);
const marksOf = createKept("pud_marks:", MarksSchema, NO_MARKS);

const forgetAll = (): void => {
  picks.forget();
  marksOf.forget();
};
if ((readScreen(OWNER, z.string()) ?? "") !== visit.owner) {
  forgetAll();
}

export const useKeptPick = picks.useKept;
export const useKeptMarks = marksOf.useKept;

/** The calculator of the course opens at this semester with these marks. Other semesters stay as they were. */
export const fillCalculator = (
  id: string,
  {
    isExamTaken,
    marks,
    stage,
  }: { readonly isExamTaken: boolean; readonly marks: Marks; readonly stage: string },
): void => {
  const others = picks.read(id).withExam.filter((other) => other !== stage);
  picks.write(id, { semester: stage, withExam: isExamTaken ? [...others, stage] : others });
  marksOf.write(id, { ...marksOf.read(id), [stage]: marks });
};

/** The student was changed in another tab, which has already marked it. */
export const followStudent = (): void => {
  visit.owner = loadOwner();
  forgetAll();
  emit();
};

/** Another student must not see the marks of the previous one in the calculator, in any tab. */
export const forgetCalculators = (): void => {
  try {
    localStorage.setItem(OWNER_KEY, String(Date.now()));
  } catch {
    // Private mode: this tab forgets them anyway.
  }
  followStudent();
};
