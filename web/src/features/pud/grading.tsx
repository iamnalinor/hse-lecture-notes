import { type ReactNode, useMemo, useState } from "react";
import { Link } from "react-router";

import type { PudPage, PudStage } from "#web/domain/pud.ts";

import { paths } from "#web/domain/paths.ts";
import {
  currentStage,
  formatWeight,
  gradeFormula,
  type GradeRow,
  gradeRows,
  semesterLabel,
  stageKey,
  thresholdText,
} from "#web/domain/pud-grading.ts";
import { Checkbox } from "#web/shared/ui/checkbox.tsx";
import { LockIcon, UnlockIcon } from "#web/shared/ui/icons.tsx";
import { SegmentedControl } from "#web/shared/ui/segmented-control.tsx";
import { useModuleNow } from "#web/shared/ui/use-module-now.ts";

import { Formula } from "./formula.tsx";

const HEAD = "py-2 text-left text-footnote font-normal text-muted";

const TAG =
  "inline-flex items-center gap-1 rounded-md whitespace-nowrap py-0.5 pr-2 pl-1.5 text-footnote";

const BLOCKING_HINT = "Пока не сдашь на порог, оценка за эту работу идет в итог вместо формулы";

/** What a work under the threshold does to the grade: said of blocking works and of every exam. */
const BlockingTag = ({ row }: { readonly row: GradeRow }) => {
  if (row.threshold !== undefined) {
    return (
      <span className={`${TAG} bg-red text-paper`} title={BLOCKING_HINT}>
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

const Row = ({ row }: { readonly row: GradeRow }) => (
  <tbody className="border-b border-rule">
    <tr className="align-baseline">
      <th className="py-3 pr-4 text-left font-normal" scope="row">
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-body font-semibold text-ink">{row.name}</span>
          <BlockingTag row={row} />
        </span>
        {row.note !== undefined && (
          <span className="block text-subhead text-pretty text-muted">{row.note}</span>
        )}
      </th>
      <td className="py-3 pr-4 text-subhead text-pretty text-muted tabular-nums">{row.when}</td>
      <td className="py-3 text-right text-body font-semibold whitespace-nowrap text-ink tabular-nums">
        {formatWeight(row.weight)}
      </td>
    </tr>
    {row.parts.map((part) => (
      <tr className="align-baseline text-subhead text-muted tabular-nums" key={part.name}>
        <th className="pr-4 pb-2.5 pl-5 text-left font-normal" scope="row">
          {part.name}
        </th>
        <td className="pr-4 pb-2.5 text-pretty">{part.when}</td>
        <td className="pb-2.5 text-right whitespace-nowrap">{formatWeight(part.weight)}</td>
      </tr>
    ))}
  </tbody>
);

const Works = ({ rows }: { readonly rows: readonly GradeRow[] }) => (
  <table className="w-full table-fixed border-collapse">
    <thead>
      <tr className="border-b border-ink">
        <th className={HEAD} scope="col">
          Элемент
        </th>
        <th className={`${HEAD} sm:w-[37%]`} scope="col">
          Когда
        </th>
        <th className={`${HEAD} w-16 text-right`} scope="col">
          Вес
        </th>
      </tr>
    </thead>
    {rows.map((row) => (
      <Row key={row.name} row={row} />
    ))}
  </table>
);

const Fact = ({ children, label }: { readonly children: ReactNode; readonly label: string }) => (
  <div>
    <dt className="text-footnote text-muted">{label}</dt>
    <dd className="mt-0.5 text-subhead text-pretty text-ink">{children}</dd>
  </div>
);

const Facts = ({ page, stage }: { readonly page: PudPage; readonly stage: PudStage }) => {
  return (
    <dl className="grid gap-x-10 gap-y-4 sm:grid-cols-2 lg:col-start-1 lg:row-start-2">
      <Fact label="Округление">
        {stage.rounding}
        {stage.rounding_by_default && (
          <>
            {" ("}
            <Link
              className="whitespace-nowrap underline decoration-current/30 underline-offset-3"
              to={paths.legalDoc("popatkus", "p_14")}
            >
              по ПОПАТКУС
            </Link>
            )
          </>
        )}
      </Fact>
      {page.final !== undefined && <Fact label="Оценка за курс">{page.final}</Fact>}
    </dl>
  );
};

/** One semester at a time: the formula, then the works behind it. Going to an optional exam changes both. */
export const Grading = ({ page }: { readonly page: PudPage }) => {
  const [picked, setPicked] = useState<number>();
  const [isExamTaken, setIsExamTaken] = useState(false);
  const now = useModuleNow();
  const at = picked ?? currentStage(page.grading, now?.span.module);
  const stage = page.grading[at];
  const formula = useMemo(
    () => (stage === undefined ? undefined : gradeFormula(stage, isExamTaken)),
    [stage, isExamTaken],
  );
  if (stage === undefined || formula === undefined) {
    return null;
  }
  return (
    <section aria-labelledby="grading" className="mt-14 scroll-mt-6">
      <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-3">
        <h2 className="text-title2 font-bold tracking-tight text-ink" id="grading">
          Оценка
        </h2>
        {stage.optional_exam !== undefined && (
          <Checkbox isChecked={isExamTaken} onToggle={setIsExamTaken}>
            Иду на экзамен
          </Checkbox>
        )}
        {page.grading.length > 1 && (
          <div className="sm:ml-auto">
            <SegmentedControl
              label="Семестр"
              onPick={setPicked}
              options={page.grading.map((item) => semesterLabel(item))}
              picked={at}
            />
          </div>
        )}
      </div>
      <div className="grid gap-x-14 gap-y-6 lg:grid-cols-2 lg:grid-rows-[auto_1fr]">
        <Formula formula={formula} key={stageKey(stage)} />
        <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <Works rows={gradeRows(stage, isExamTaken)} />
        </div>
        <Facts page={page} stage={stage} />
      </div>
    </section>
  );
};
