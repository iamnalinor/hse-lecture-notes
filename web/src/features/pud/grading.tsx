import { type ReactNode, useMemo } from "react";
import { Link } from "react-router";

import type { PudPage, PudStage } from "#web/domain/pud.ts";

import { ROUNDING_CLAUSE } from "#web/domain/legal.ts";
import { paths } from "#web/domain/paths.ts";
import {
  formatWeight,
  gradeFormula,
  type GradeRow,
  gradeRows,
  stageKey,
} from "#web/domain/pud-grading.ts";
import { BlockingTag } from "#web/shared/grading/blocking-tag.tsx";
import { RoundedNote } from "#web/shared/grading/rounded-note.tsx";
import { ExamCheckbox, SemesterPicker, usePickedStage } from "#web/shared/grading/stage-picker.tsx";
import { CalculatorIcon } from "#web/shared/ui/icons.tsx";
import { PudLink } from "#web/shared/ui/pud-link.tsx";

import { Formula } from "./formula.tsx";

const HEAD = "py-2 text-left text-footnote font-normal text-muted";

const Row = ({ row }: { readonly row: GradeRow }) => (
  <tbody className="border-b border-rule">
    <tr className="align-baseline">
      <th className="py-3 pr-4 text-left font-normal" scope="row">
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="inline-flex flex-wrap items-baseline gap-x-2.5">
            <span className="text-body font-semibold text-ink">{row.name}</span>
            {row.isRounded && <RoundedNote />}
          </span>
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

const Works = ({ rows }: { readonly rows: readonly GradeRow[] }) => {
  const sum = rows.reduce((total, row) => total + row.weight, 0);
  return (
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
      {/* Works with a bonus: the weights do not add up to the whole. */}
      {Math.abs(sum - 1) > 1e-9 && (
        <tfoot>
          <tr className="align-baseline text-subhead text-muted tabular-nums">
            <th className="pt-3 text-left font-normal" colSpan={2} scope="row">
              Сумма
            </th>
            <td className="pt-3 text-right whitespace-nowrap">{formatWeight(sum)}</td>
          </tr>
        </tfoot>
      )}
    </table>
  );
};

const Fact = ({ children, label }: { readonly children: ReactNode; readonly label: string }) => (
  <div>
    <dt className="text-footnote text-muted">{label}</dt>
    <dd className="mt-0.5 text-subhead text-pretty text-ink">{children}</dd>
  </div>
);

const Facts = ({ page, stage }: { readonly page: PudPage; readonly stage: PudStage }) => {
  return (
    <dl className="grid gap-x-6 gap-y-4 sm:auto-cols-fr sm:grid-flow-col">
      <Fact label="Округление">
        {stage.rounding}
        {stage.rounding_by_default && (
          <>
            {" ("}
            <Link
              className="whitespace-nowrap underline decoration-current/30 underline-offset-3"
              to={paths.legalDoc(ROUNDING_CLAUSE.slug, ROUNDING_CLAUSE.anchor)}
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

/** One semester at a time: what is picked in the top row changes everything under it. */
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
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 lg:col-span-2">
        <h2 className="text-title2 font-bold tracking-tight text-ink" id="grading">
          Оценка
        </h2>
        <SemesterPicker page={page} picked={picked} />
        <ExamCheckbox picked={picked} />
        <PudLink
          className="hit-44 relative inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-mark pr-3.5 pl-2.5 text-subhead font-semibold whitespace-nowrap text-white no-underline transition-[filter] after:-inset-1 hover:brightness-90 lg:ml-auto"
          to={paths.calculator(page.id)}
        >
          <CalculatorIcon size={17} />В калькулятор
        </PudLink>
      </div>
      <div className="min-w-0">
        <Formula formula={formula} key={stageKey(stage)} />
      </div>
      <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-2">
        <Works rows={gradeRows(stage, isExamTaken)} />
      </div>
      <div className="lg:col-start-1 lg:row-start-3 lg:self-end">
        <Facts page={page} stage={stage} />
      </div>
    </section>
  );
};
