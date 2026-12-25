import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useMemo, useState } from "react";
import { Link } from "react-router";

import type { PudPage, PudStage } from "#web/domain/pud.ts";

import { curriculumQuery } from "#web/api/queries.ts";
import { paths } from "#web/domain/paths.ts";
import {
  courseGrade,
  currentStage,
  decimal,
  extraWeight,
  formatWeight,
  gradeFormulas,
  type GradeRow,
  gradeRows,
  roundingLabel,
  semesterLabel,
  skipCondition,
  stageKey,
} from "#web/domain/pud-grading.ts";
import { Checkbox } from "#web/shared/ui/checkbox.tsx";
import { LockIcon } from "#web/shared/ui/icons.tsx";
import { SegmentedControl } from "#web/shared/ui/segmented-control.tsx";
import { useToday } from "#web/shared/ui/today.ts";

import { Formula } from "./formula.tsx";

const HEAD = "py-2 text-left text-footnote font-normal text-muted";

const Row = ({ row }: { readonly row: GradeRow }) => (
  <tr className="border-b border-rule align-baseline">
    <th className="py-3 pr-4 text-left font-normal" scope="row">
      <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="text-body font-semibold text-ink">{row.name}</span>
        {row.threshold !== undefined && (
          <span className="inline-flex h-5.5 items-center gap-1 rounded-md bg-red/7 pr-2 pl-1.5 text-footnote font-semibold whitespace-nowrap text-red-deep">
            <LockIcon size={13} />
            порог {decimal(row.threshold)}
          </span>
        )}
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
);

const Works = ({ rows }: { readonly rows: readonly GradeRow[] }) => (
  <table className="mt-6 w-full table-fixed border-collapse">
    <thead>
      <tr className="border-b border-ink">
        <th className={HEAD} scope="col">
          Элемент
        </th>
        <th className={HEAD} scope="col">
          Когда
        </th>
        <th className={`${HEAD} w-16 text-right`} scope="col">
          Вес
        </th>
      </tr>
    </thead>
    <tbody>
      {rows.map((row) => (
        <Row key={row.name} row={row} />
      ))}
    </tbody>
  </table>
);

const Fact = ({ children, label }: { readonly children: ReactNode; readonly label: string }) => (
  <div>
    <dt className="text-footnote text-muted">{label}</dt>
    <dd className="mt-0.5 text-subhead text-pretty text-ink">{children}</dd>
  </div>
);

const Facts = ({ page, stage }: { readonly page: PudPage; readonly stage: PudStage }) => {
  const course = courseGrade(page);
  const extra = extraWeight(stage);
  return (
    <dl className="mt-5 grid gap-x-10 gap-y-4 sm:grid-cols-3">
      <Fact label="Округление">
        {roundingLabel(stage)}
        {stage.rounding === undefined && (
          <span className="block text-muted">
            В ПУДе не указано, действует{" "}
            <Link
              className="underline decoration-current/30 underline-offset-3 hover:text-ink"
              to={paths.legalDoc("popatkus", "p_14")}
            >
              общее правило ВШЭ
            </Link>
          </span>
        )}
      </Fact>
      {course !== undefined && <Fact label="Оценка за курс">{course}</Fact>}
      {extra !== undefined && (
        <Fact label="Сумма весов">{formatWeight(extra)}, но оценка не выше 10</Fact>
      )}
    </dl>
  );
};

/** One semester at a time: the formula, then the works behind it. Going to an optional exam changes both. */
export const Grading = ({ page }: { readonly page: PudPage }) => {
  const [picked, setPicked] = useState<number>();
  const [isExamTaken, setIsExamTaken] = useState(false);
  const spans = useQuery(curriculumQuery).data?.moduleSpans;
  const today = useToday();
  const at = picked ?? currentStage(page.grading, spans, today);
  const stage = page.grading[at];
  const formulas = useMemo(
    () => (stage === undefined ? [] : gradeFormulas(stage, isExamTaken)),
    [stage, isExamTaken],
  );
  if (stage === undefined) {
    return null;
  }
  const condition = skipCondition(stage);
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
      <div className="space-y-2" key={stageKey(stage)}>
        {formulas.map((formula) => (
          <Formula formula={formula} key={formula.name} />
        ))}
      </div>
      {condition !== undefined && (
        <p className="mt-2 text-subhead text-pretty text-muted">{condition}</p>
      )}
      <Works rows={gradeRows(stage, isExamTaken, spans)} />
      <Facts page={page} stage={stage} />
    </section>
  );
};
