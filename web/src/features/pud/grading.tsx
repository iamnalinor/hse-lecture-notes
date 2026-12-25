import { type ReactNode, useMemo } from "react";
import { Link } from "react-router";

import type { PudPage, PudStage } from "#web/domain/pud.ts";

import { paths } from "#web/domain/paths.ts";
import {
  formatWeight,
  gradeFormula,
  type GradeRow,
  gradeRows,
  stageKey,
} from "#web/domain/pud-grading.ts";
import { ChevronIcon } from "#web/shared/ui/icons.tsx";
import { PudLink } from "#web/shared/ui/pud-link.tsx";

import { BlockingTag } from "./blocking-tag.tsx";
import { Formula } from "./formula.tsx";
import { ExamCheckbox, SemesterPicker, usePickedStage } from "./stage-picker.tsx";

const HEAD = "py-2 text-left text-footnote font-normal text-muted";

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
    <dl className="grid grow gap-x-6 gap-y-4 sm:auto-cols-fr sm:grid-flow-col">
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
  const picked = usePickedStage(page);
  const { isExamTaken, stage } = picked;
  const formula = useMemo(
    () => (stage === undefined ? undefined : gradeFormula(stage, isExamTaken)),
    [stage, isExamTaken],
  );
  if (stage === undefined || formula === undefined) {
    return null;
  }
  return (
    <section
      aria-labelledby="grading"
      className="mt-14 grid scroll-mt-6 gap-x-14 gap-y-6 lg:grid-cols-2 lg:grid-rows-[auto_auto_1fr]"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h2 className="text-title2 font-bold tracking-tight text-ink" id="grading">
          Оценка
        </h2>
        <SemesterPicker page={page} picked={picked} />
        <div className="empty:hidden sm:ml-auto">
          <ExamCheckbox picked={picked} />
        </div>
      </div>
      <div className="min-w-0">
        <Formula formula={formula} key={stageKey(stage)} />
      </div>
      <div className="min-w-0 lg:col-start-2 lg:row-span-3 lg:row-start-1">
        <Works rows={gradeRows(stage, isExamTaken)} />
      </div>
      <div className="flex flex-col gap-x-6 gap-y-4 sm:flex-row sm:items-start lg:col-start-1 lg:row-start-3">
        <Facts page={page} stage={stage} />
        <PudLink
          className="group flex min-h-11 shrink-0 items-center justify-between gap-3 rounded-xl border border-rule bg-card px-4 py-3 text-subhead font-semibold whitespace-nowrap text-ink no-underline transition-colors hover:border-ink/30"
          to={paths.pudCalculator(page.id)}
        >
          В калькулятор
          <span className="text-muted transition-colors group-hover:text-ink">
            <ChevronIcon size={16} />
          </span>
        </PudLink>
      </div>
    </section>
  );
};
