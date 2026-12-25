import { useMemo, useState } from "react";
import { z } from "zod";

import type { PudPage, PudStage } from "#web/domain/pud.ts";

import { currentStage, semesterLabel, stageKey } from "#web/domain/pud-grading.ts";
import { readScreen, writeScreen } from "#web/shared/offline/site-reload.ts";
import { Checkbox } from "#web/shared/ui/checkbox.tsx";
import { SegmentedControl } from "#web/shared/ui/segmented-control.tsx";
import { useBrowserValue } from "#web/shared/ui/use-browser-value.ts";
import { useModuleNow } from "#web/shared/ui/use-module-now.ts";

type PickedStage = {
  readonly at: number;
  readonly isExamTaken: boolean;
  readonly pick: (at: number) => void;
  readonly setIsExamTaken: (isTaken: boolean) => void;
  readonly stage: PudStage | undefined;
};

const PickSchema = z.object({
  semester: z.string().optional(),
  /** The semesters whose optional exam the reader goes to. */
  withExam: z.array(z.string()),
});
type Pick = z.infer<typeof PickSchema>;

/** What was picked for a course, kept between its syllabus and its calculator. The published page has none. */
const usePick = (id: string): readonly [Pick, (next: Pick) => void] => {
  const name = `pud_stage:${id}`;
  const isReady = useBrowserValue(() => true, false);
  const kept = useMemo(() => (isReady ? readScreen(name, PickSchema) : undefined), [isReady, name]);
  const [picked, setPicked] = useState<Pick>();
  return [
    picked ?? kept ?? { withExam: [] },
    (next) => {
      setPicked(next);
      writeScreen(name, next);
    },
  ];
};

/** The semester the reader looks at, the current one at first, and whether they go to its optional exam: each has its own. */
export const usePickedStage = (page: PudPage): PickedStage => {
  const [picked, setPicked] = usePick(page.id);
  const now = useModuleNow();
  const pickedAt = page.grading.findIndex((item) => stageKey(item) === picked.semester);
  const at = pickedAt === -1 ? currentStage(page.grading, now?.span.module) : pickedAt;
  const stage = page.grading[at];
  const key = stage === undefined ? "" : stageKey(stage);
  return {
    at,
    isExamTaken: picked.withExam.includes(key),
    pick: (next) => {
      const item = page.grading[next];
      setPicked({ ...picked, semester: item === undefined ? undefined : stageKey(item) });
    },
    setIsExamTaken: (isTaken) => {
      const others = picked.withExam.filter((other) => other !== key);
      setPicked({ ...picked, withExam: isTaken ? [...others, key] : others });
    },
    stage,
  };
};

type Props = { readonly page: PudPage; readonly picked: PickedStage };

export const SemesterPicker = ({ page, picked }: Props) =>
  page.grading.length > 1 && (
    <SegmentedControl
      label="Семестр"
      onPick={picked.pick}
      options={page.grading.map((item) => semesterLabel(item))}
      picked={picked.at}
    />
  );

export const ExamCheckbox = ({ picked }: { readonly picked: PickedStage }) =>
  picked.stage?.optional_exam !== undefined && (
    <Checkbox isChecked={picked.isExamTaken} onToggle={picked.setIsExamTaken}>
      Иду на экзамен
    </Checkbox>
  );
