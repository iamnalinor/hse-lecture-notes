import { useMemo, useState } from "react";
import { z } from "zod";

import type { Marks } from "#web/domain/pud-calculator.ts";

import { forgetScreen, readScreen, writeScreen } from "#web/shared/offline/site-reload.ts";
import { useBrowserValue } from "#web/shared/ui/use-browser-value.ts";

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

const PICK = "pud_stage:";
const MARKS = "pud_marks:";
const pickName = (id: string): string => PICK + id;
const marksName = (id: string): string => MARKS + id;

/** The storage may refuse to write: the pages of one visit pass the values through memory. */
const memory = new Map<string, unknown>();

const read = <T>(name: string, schema: z.ZodType<T>): T | undefined =>
  memory.has(name) ? schema.parse(memory.get(name)) : readScreen(name, schema);

const write = (name: string, value: unknown): void => {
  memory.set(name, value);
  writeScreen(name, value);
};

/** The published page has nothing kept: it is read after the hydration. */
const useKept = <T>(
  name: string,
  schema: z.ZodType<T>,
  empty: T,
): readonly [T, (next: T) => void] => {
  const isReady = useBrowserValue(() => true, false);
  const kept = useMemo(() => (isReady ? read(name, schema) : undefined), [isReady, name, schema]);
  const [changed, setChanged] = useState<T>();
  return [
    changed ?? kept ?? empty,
    (next) => {
      setChanged(next);
      write(name, next);
    },
  ];
};

export const useKeptPick = (id: string) => useKept(pickName(id), PickSchema, NO_PICK);

export const useKeptMarks = (id: string) =>
  useKept<MarksByStage>(marksName(id), MarksSchema, NO_MARKS);

/** The calculator of the course opens at this semester with these marks. Other semesters stay as they were. */
export const fillCalculator = (
  id: string,
  {
    isExamTaken,
    marks,
    stage,
  }: { readonly isExamTaken: boolean; readonly marks: Marks; readonly stage: string },
): void => {
  const { withExam } = read(pickName(id), PickSchema) ?? NO_PICK;
  const others = withExam.filter((other) => other !== stage);
  write(pickName(id), { semester: stage, withExam: isExamTaken ? [...others, stage] : others });
  write(marksName(id), { ...read(marksName(id), MarksSchema), [stage]: marks });
};

/** Another student must not see the marks of the previous one in the calculator. */
export const forgetCalculators = (): void => {
  // Also what this visit read from the storage and never changed: the names are not known here.
  forgetScreen((name) => name.startsWith(PICK) || name.startsWith(MARKS));
  memory.clear();
};
