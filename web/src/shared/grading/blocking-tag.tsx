import { type GradeRow, thresholdText } from "#web/domain/pud-grading.ts";
import { LockIcon, UnlockIcon } from "#web/shared/ui/icons.tsx";

const TAG =
  "inline-flex items-center gap-1 rounded-md whitespace-nowrap py-0.5 pr-2 pl-1.5 text-footnote";

const BLOCKING_HINT =
  "Ниже порога итог равен этой оценке, а если таких работ несколько — самой низкой";

/** The blocking work in the calculator: only the lock, its threshold is in the hint. */
export const BlockingLock = ({ threshold }: { readonly threshold: number }) => {
  const hint = `Блокирующий, порог ${thresholdText(threshold)}`;
  return (
    <span
      className="inline-flex items-center gap-1 self-center text-footnote text-red"
      title={hint}
    >
      <LockIcon isFilled size={15} />
      <span aria-hidden="true">{thresholdText(threshold)}</span>
      <span className="sr-only">{hint}</span>
    </span>
  );
};

/** What a work under the threshold does to the grade: said of blocking works and of every exam. */
export const BlockingTag = ({ row }: { readonly row: GradeRow }) => {
  if (row.threshold !== undefined) {
    return (
      <span className={`${TAG} bg-red-soft text-red-deep`} title={BLOCKING_HINT}>
        <LockIcon size={13} />
        <span>
          <span className="sr-only">блокирующий, </span>порог {thresholdText(row.threshold)}
        </span>
      </span>
    );
  }
  return row.isExam ? (
    <span className={`${TAG} border border-ex/45 text-ex`}>
      <UnlockIcon size={13} />
      неблокирующий
    </span>
  ) : null;
};
