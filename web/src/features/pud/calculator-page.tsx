import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router";

import type { PudPage, PudStage } from "#web/domain/pud.ts";

import { pudIndexQuery, usePudPage } from "#web/api/queries.ts";
import { notFound } from "#web/api/use-course.ts";
import { paths } from "#web/domain/paths.ts";
import {
  type CalculatedGrade,
  calculateGrade,
  type MarkField,
  markFields,
  type Marks,
  pointsOf,
} from "#web/domain/pud-calculator.ts";
import {
  formatMark,
  formatPoints,
  formatWeight,
  type GradeRow,
  gradeRows,
  stageKey,
  thresholdText,
} from "#web/domain/pud-grading.ts";
import { DocumentByline } from "#web/shared/ui/document-byline.tsx";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";

import { BlockingLock } from "./blocking-tag.tsx";
import { MarkControl } from "./mark-control.tsx";
import { ExamCheckbox, SemesterPicker, usePickedStage } from "./stage-picker.tsx";

/** Works counted in points have maximums of their own: «из 2,9». */
const Max = ({ field }: { readonly field: MarkField | undefined }) =>
  field !== undefined &&
  field.max !== 10 && (
    <span className="text-footnote font-normal whitespace-nowrap text-muted">
      из {formatMark(field.max)}
    </span>
  );

/** On a phone the slider takes a line of its own under the name and the numbers. */
const ROW =
  "grid grid-cols-[minmax(0,1fr)_3rem_2.5rem_3rem] items-center gap-x-3 gap-y-1 py-1.5 sm:grid-cols-[minmax(0,1fr)_14rem_3rem_2.5rem_3rem] sm:gap-x-4 sm:py-0";

type Setting = {
  readonly marks: Marks;
  readonly onSet: (key: string, mark: number | undefined) => void;
};

const Weight = ({ weight }: { readonly weight: number }) => (
  <span className="text-right text-footnote font-normal whitespace-nowrap text-muted tabular-nums">
    {formatWeight(weight)}
  </span>
);

const NAME = "flex min-w-0 flex-wrap items-baseline gap-x-2 py-1.5 leading-snug text-ink";

const Work = ({
  marks,
  onSet,
  row,
  stage,
}: Setting & { readonly row: GradeRow; readonly stage: PudStage }) => {
  const fields = markFields(stage, row);
  const control = (field: MarkField | undefined, label: string) => {
    if (field === undefined) {
      return null;
    }
    const mark = marks[field.key];
    return (
      <>
        <MarkControl
          label={field.max === 10 ? label : `${label}, максимум ${formatMark(field.max)}`}
          mark={mark}
          max={field.max}
          onSet={(next) => {
            onSet(field.key, next);
          }}
        />
        <Weight weight={field.weight} />
        <span
          className={`text-right text-subhead tabular-nums ${mark === undefined ? "text-faint" : "text-ink"}`}
          title="Вклад в итог"
        >
          {formatPoints(pointsOf(field, mark ?? 0))}
        </span>
      </>
    );
  };
  const head = (
    <span className={`${NAME} text-body font-semibold`}>
      {row.name}
      {row.threshold !== undefined && <BlockingLock threshold={row.threshold} />}
      {row.parts.length === 0 && <Max field={fields[0]} />}
    </span>
  );
  return row.parts.length > 0 ? (
    <li className="py-1">
      {head}
      <ul>
        {row.parts.map((part, at) => (
          <li className={`${ROW} min-h-9`} key={part.name}>
            <span className={`${NAME} pl-4 text-subhead`}>
              {part.name} <Max field={fields[at]} />
            </span>
            {control(fields[at], part.name)}
          </li>
        ))}
      </ul>
    </li>
  ) : (
    <li className={`${ROW} min-h-11`}>
      {head}
      {control(fields[0], row.name)}
    </li>
  );
};

type Shown = {
  readonly color?: string;
  /** The sum is there, but a blocking work does not let it become the grade. */
  readonly isBlocked?: boolean;
  readonly label: string;
  readonly mark: string;
  readonly note?: string | undefined;
};

const roundingNote = ({ examNeededBelow, rounded }: CalculatedGrade): string =>
  examNeededBelow === undefined
    ? `Округлится до ${String(rounded)}`
    : `Без экзамена нужно от ${formatMark(examNeededBelow)}`;

/** «Неуд», «удовл», «хор», «отл». */
const colorOf = (rounded: number): string => {
  if (rounded < 4) {
    return "text-red";
  }
  if (rounded < 6) {
    return "text-org";
  }
  return rounded < 8 ? "text-def" : "text-ex";
};

const shownOf = (grade: CalculatedGrade | undefined): Shown => {
  if (grade === undefined) {
    return { label: "Итог", mark: formatMark(0) };
  }
  const { failed, isComplete, rounded, value } = grade;
  const label = isComplete ? "Итог" : "Пока набрано";
  const mark = formatMark(value);
  if (failed?.threshold !== undefined) {
    const note = `Такой оценки не будет: ${failed.name} ниже порога ${thresholdText(failed.threshold)}`;
    return { color: "text-red", isBlocked: true, label, mark, note };
  }
  return isComplete
    ? { color: colorOf(rounded), label, mark, note: roundingNote(grade) }
    : { label, mark };
};

/** The sum under the column of points. Stays at the bottom of the screen while the works scroll. */
const Result = ({ grade }: { readonly grade: CalculatedGrade | undefined }) => {
  const { color = "text-ink", isBlocked = false, label, mark, note } = shownOf(grade);
  return (
    <output className="sticky bottom-0 flex min-h-20 items-center justify-between gap-4 border-t-2 border-ink bg-paper py-3">
      <span className="min-w-0">
        <span className="block text-title3 font-semibold text-ink">{label}</span>
        {note !== undefined && (
          <span
            className={`block text-subhead text-pretty ${isBlocked ? "text-red-deep" : "text-muted"}`}
          >
            {note}
          </span>
        )}
      </span>
      <span className={`text-title1 font-bold tracking-tight tabular-nums ${color}`}>{mark}</span>
    </output>
  );
};

/** The marks set for every semester stay until the page is left. */
const Calculator = ({ page }: { readonly page: PudPage }) => {
  const [marksByStage, setMarksByStage] = useState<Readonly<Record<string, Marks>>>({});
  const picked = usePickedStage(page);
  const { isExamTaken, stage } = picked;
  if (stage === undefined) {
    return null;
  }
  const key = stageKey(stage);
  const marks = marksByStage[key] ?? {};
  const onSet = (field: string, mark: number | undefined) => {
    setMarksByStage((before) => ({ ...before, [key]: { ...before[key], [field]: mark } }));
  };
  return (
    <>
      <div className="my-4 flex flex-wrap items-center justify-between gap-x-5 gap-y-3 sm:mt-5">
        <h1 className="text-title1 font-bold tracking-tight text-ink">Калькулятор оценки</h1>
        <SemesterPicker page={page} picked={picked} />
      </div>
      {stage.optional_exam !== undefined && (
        <div className="mb-3 flex sm:justify-end">
          <ExamCheckbox picked={picked} />
        </div>
      )}
      {/* The key: a field keeps the text being typed, and semesters have works with the same names. */}
      <ul className="divide-y divide-rule border-t border-rule" key={key}>
        {gradeRows(stage, isExamTaken).map((row) => (
          <Work key={row.name} marks={marks} onSet={onSet} row={row} stage={stage} />
        ))}
      </ul>
      <Result grade={calculateGrade(stage, isExamTaken, marks)} />
    </>
  );
};

export const Component = () => {
  const id = useParams()["pudId"] ?? "";
  const index = useQuery(pudIndexQuery).data;
  if (index?.every((entry) => entry.id !== id || !entry.hasGrading) === true) {
    notFound();
  }
  const page = usePudPage(id);
  useDocumentTitle(`${page.title} · Калькулятор оценки`);

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <nav aria-label="Навигация" className="flex items-center pt-6 lg:pt-12">
        <DocumentByline parentName={page.title} parentTo={paths.pud(id)} />
      </nav>
      <Calculator key={page.id} page={page} />
    </div>
  );
};
