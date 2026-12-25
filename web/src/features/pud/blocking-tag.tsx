import { type GradeRow, thresholdText } from "#web/domain/pud-grading.ts";
import { LockIcon, UnlockIcon } from "#web/shared/ui/icons.tsx";

const TAG =
  "inline-flex items-center gap-1 rounded-md whitespace-nowrap py-0.5 pr-2 pl-1.5 text-footnote";

const BLOCKING_HINT = "Пока не сдашь на порог, оценка за эту работу идет в итог вместо формулы";

/** What a work under the threshold does to the grade: said of blocking works and of every exam. */
export const BlockingTag = ({ row }: { readonly row: GradeRow }) => {
  if (row.threshold !== undefined) {
    return (
      <span className={`${TAG} bg-red-soft text-red-deep`} title={BLOCKING_HINT}>
        <LockIcon size={13} />
        <span>
          <span className="max-sm:sr-only">блокирующий, </span>порог {thresholdText(row.threshold)}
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
