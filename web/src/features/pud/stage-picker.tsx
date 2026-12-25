import { useState } from "react";

import type { PudPage, PudStage } from "#web/domain/pud.ts";

import { currentStage, semesterLabel, stageKey } from "#web/domain/pud-grading.ts";
import { Checkbox } from "#web/shared/ui/checkbox.tsx";
import { SegmentedControl } from "#web/shared/ui/segmented-control.tsx";
import { useModuleNow } from "#web/shared/ui/use-module-now.ts";

type PickedStage = {
  readonly at: number;
  readonly isExamTaken: boolean;
  readonly pick: (at: number) => void;
  readonly setIsExamTaken: (isTaken: boolean) => void;
  readonly stage: PudStage | undefined;
};

/** The semester the reader looks at, the current one at first, and whether they go to its optional exam: each has its own. */
export const usePickedStage = (page: PudPage): PickedStage => {
  const [picked, setPicked] = useState<number>();
  const [taken, setTaken] = useState<Readonly<Record<string, boolean>>>({});
  const now = useModuleNow();
  const at = picked ?? currentStage(page.grading, now?.span.module);
  const stage = page.grading[at];
  const key = stage === undefined ? "" : stageKey(stage);
  return {
    at,
    isExamTaken: taken[key] ?? false,
    pick: setPicked,
    setIsExamTaken: (isTaken) => {
      setTaken((before) => ({ ...before, [key]: isTaken }));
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

export const ExamCheckbox = ({ picked }: Pick<Props, "picked">) =>
  picked.stage?.optional_exam !== undefined && (
    <Checkbox isChecked={picked.isExamTaken} onToggle={picked.setIsExamTaken}>
      Иду на экзамен
    </Checkbox>
  );
