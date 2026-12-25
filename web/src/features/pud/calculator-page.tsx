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
  parseMark,
  type TypedMarks,
} from "#web/domain/pud-calculator.ts";
import {
  formatMark,
  formatWeight,
  type GradeRow,
  gradeRows,
  stageKey,
  thresholdText,
} from "#web/domain/pud-grading.ts";
import { DocumentByline } from "#web/shared/ui/document-byline.tsx";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";
import { useBrowserValue } from "#web/shared/ui/use-browser-value.ts";

import { BlockingTag } from "./blocking-tag.tsx";
import { StagePicker, usePickedStage } from "./stage-picker.tsx";

/** «27 % · 7 ноября». */
const metaOf = ({ weight, when }: { readonly weight: number; readonly when: string }): string =>
  [formatWeight(weight), when].filter((part) => part !== "").join(" · ");

type MarkInputProps = {
  readonly field: MarkField;
  readonly label: string;
  readonly onType: (key: string, text: string) => void;
  readonly text: string;
};

const MarkInput = ({ field, label, onType, text }: MarkInputProps) => {
  const isWrong = parseMark(text, field.max) === null;
  // The published page shows the fields before its script runs: a mark typed then would not be counted.
  const isReady = useBrowserValue(() => true, false);
  return (
    <input
      aria-invalid={isWrong}
      aria-label={`${label}, оценка от 0 до ${formatMark(field.max)}`}
      autoComplete="off"
      className={`h-11 w-18 rounded-lg border bg-card text-center text-title3 font-semibold text-ink tabular-nums transition-colors duration-200 placeholder:text-body placeholder:font-normal placeholder:text-faint ${isWrong ? "border-red text-red-deep" : "border-rule hover:border-muted/60"}`}
      disabled={!isReady}
      inputMode="decimal"
      maxLength={5}
      onChange={(event) => {
        onType(field.key, event.target.value);
      }}
      placeholder={field.max === 10 ? "–" : `/ ${formatMark(field.max)}`}
      type="text"
      value={text}
    />
  );
};

type Typing = {
  readonly onType: (key: string, text: string) => void;
  readonly typed: TypedMarks;
};

const Row = ({
  onType,
  row,
  stage,
  typed,
}: Typing & { readonly row: GradeRow; readonly stage: PudStage }) => {
  const fields = markFields(stage, row);
  const [whole] = fields;
  const input = (field: MarkField | undefined, label: string) =>
    field !== undefined && (
      <MarkInput field={field} label={label} onType={onType} text={typed[field.key] ?? ""} />
    );
  return (
    <tbody className="border-b border-rule">
      <tr>
        <th className="py-3.5 pr-4 text-left font-normal" scope="row">
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="text-body font-semibold text-ink">{row.name}</span>
            <BlockingTag row={row} />
          </span>
          <span className="mt-0.5 block text-subhead text-pretty text-muted tabular-nums">
            {metaOf(row)}
          </span>
          {row.note !== undefined && (
            <span className="block text-subhead text-pretty text-muted">{row.note}</span>
          )}
        </th>
        <td className="w-18">{row.parts.length === 0 && input(whole, row.name)}</td>
      </tr>
      {row.parts.map((part, at) => (
        <tr key={part.name}>
          <th className="pr-4 pb-3.5 pl-5 text-left font-normal" scope="row">
            <span className="block text-body text-ink">{part.name}</span>
            <span className="block text-subhead text-pretty text-muted tabular-nums">
              {metaOf(part)}
            </span>
          </th>
          <td className="w-18 pb-3.5">{input(fields[at], part.name)}</td>
        </tr>
      ))}
    </tbody>
  );
};

const resultNote = (grade: CalculatedGrade | undefined): string => {
  if (grade === undefined) {
    return "Впиши свои оценки, и здесь появится итог";
  }
  if (grade.failed?.threshold !== undefined) {
    return `${grade.failed.name} ниже порога ${thresholdText(grade.failed.threshold)}, поэтому в итог идет эта оценка`;
  }
  if (!grade.isComplete) {
    return "Пустые поля считаются как 0";
  }
  return grade.examNeededBelow === undefined
    ? `До округления ${formatMark(grade.value)}`
    : `Чтобы не сдавать экзамен, нужно набрать от ${formatMark(grade.examNeededBelow)}`;
};

/** The rounded grade once every mark is there, before that the sum so far. */
const resultOf = (
  grade: CalculatedGrade | undefined,
): { readonly label: string; readonly mark: string } => {
  if (grade === undefined) {
    return { label: "Итог", mark: "–" };
  }
  return grade.isComplete || grade.failed !== undefined
    ? { label: "Итог", mark: formatMark(grade.rounded) }
    : { label: "Пока набрано", mark: formatMark(grade.value) };
};

const Result = ({ grade }: { readonly grade: CalculatedGrade | undefined }) => {
  const { label, mark } = resultOf(grade);
  return (
    <output className="sticky bottom-3 flex min-h-24 items-center justify-between gap-6 rounded-xl bg-wash px-5 py-4">
      <span>
        <span className="block text-title3 font-bold text-ink">{label}</span>
        <span className="block text-subhead text-pretty text-muted">{resultNote(grade)}</span>
      </span>
      <span className="text-display leading-none font-bold tracking-tight text-ink tabular-nums">
        {mark}
      </span>
    </output>
  );
};

type WorksProps = Typing & { readonly isExamTaken: boolean; readonly stage: PudStage };

/** The works of the semester with a field for the mark of each, and the grade they give. */
const Works = ({ isExamTaken, onType, stage, typed }: WorksProps) => (
  <>
    <table className="w-full border-collapse border-t border-rule">
      <thead className="sr-only">
        <tr>
          <th scope="col">Элемент</th>
          <th scope="col">{stage.in_points ? "Баллы" : "Оценка"}</th>
        </tr>
      </thead>
      {gradeRows(stage, isExamTaken).map((row) => (
        <Row key={row.name} onType={onType} row={row} stage={stage} typed={typed} />
      ))}
    </table>
    <Result grade={calculateGrade(stage, isExamTaken, typed)} />
  </>
);

/** The marks typed in for every semester stay until the page is left. */
const Calculator = ({ page }: { readonly page: PudPage }) => {
  const [typed, setTyped] = useState<Readonly<Record<string, TypedMarks>>>({});
  const picked = usePickedStage(page);
  const { isExamTaken, stage } = picked;
  if (stage === undefined) {
    return null;
  }
  const key = stageKey(stage);
  const type = (field: string, text: string) => {
    setTyped((before) => ({ ...before, [key]: { ...before[key], [field]: text } }));
  };
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 empty:hidden">
        <StagePicker page={page} picked={picked} />
      </div>
      <Works isExamTaken={isExamTaken} onType={type} stage={stage} typed={typed[key] ?? {}} />
    </div>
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
    <div className="mx-auto max-w-xl px-4 pb-20">
      <nav aria-label="Навигация" className="flex items-center pt-6 lg:pt-12">
        <DocumentByline parentName={page.title} parentTo={paths.pud(id)} />
      </nav>
      <h1 className="mt-4 mb-6 text-title1 font-bold tracking-tight text-balance text-ink sm:mt-5">
        Калькулятор оценки
      </h1>
      <Calculator key={page.id} page={page} />
    </div>
  );
};
