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
import { DocPage } from "#web/shared/ui/doc-page.tsx";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";

import { BlockingTag } from "./blocking-tag.tsx";
import { StagePicker, usePickedStage } from "./stage-picker.tsx";

const HEAD = "py-2 text-left text-footnote font-normal text-muted";
const WEIGHT = "pr-4 text-right font-semibold whitespace-nowrap tabular-nums";
const MARK = "w-16 text-right";

type MarkInputProps = {
  readonly field: MarkField;
  readonly label: string;
  readonly onType: (key: string, text: string) => void;
  readonly text: string;
};

const MarkInput = ({ field, label, onType, text }: MarkInputProps) => {
  const isWrong = parseMark(text, field.max) === null;
  return (
    <input
      aria-invalid={isWrong}
      aria-label={`${label}, оценка от 0 до ${formatMark(field.max)}`}
      autoComplete="off"
      className={`h-10 w-16 rounded-lg border bg-card text-center text-body font-semibold text-ink tabular-nums transition-colors duration-200 placeholder:font-normal placeholder:text-faint ${isWrong ? "border-red text-red-deep" : "border-rule hover:border-muted/60"}`}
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
        <th className="py-3 pr-3 text-left font-normal" scope="row">
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="text-body font-semibold text-ink">{row.name}</span>
            <BlockingTag row={row} />
          </span>
          {row.note !== undefined && (
            <span className="block text-subhead text-pretty text-muted">{row.note}</span>
          )}
          {row.when !== "" && (
            <span className="block text-subhead text-pretty text-muted tabular-nums">
              {row.when}
            </span>
          )}
        </th>
        <td className={`${WEIGHT} text-body text-ink`}>{formatWeight(row.weight)}</td>
        <td className={MARK}>{row.parts.length === 0 && input(whole, row.name)}</td>
      </tr>
      {row.parts.map((part, at) => (
        <tr className="text-subhead text-muted tabular-nums" key={part.name}>
          <th className="pr-3 pb-2.5 pl-5 text-left font-normal" scope="row">
            <span className="text-ink">{part.name}</span>
            {part.when !== "" && <span className="block text-pretty">{part.when}</span>}
          </th>
          <td className={`${WEIGHT} pb-2.5`}>{formatWeight(part.weight)}</td>
          <td className={`${MARK} pb-2.5`}>{input(fields[at], part.name)}</td>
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
    <output className="flex items-center justify-between gap-4">
      <span>
        <span className="block text-body font-semibold text-ink">{label}</span>
        <span className="block text-subhead text-pretty text-muted">{resultNote(grade)}</span>
      </span>
      <span className="w-16 text-center text-large font-bold text-ink tabular-nums">{mark}</span>
    </output>
  );
};

type WorksProps = Typing & { readonly isExamTaken: boolean; readonly stage: PudStage };

/** The works of the semester with a field for the mark of each, and the grade they give. */
const Works = ({ isExamTaken, onType, stage, typed }: WorksProps) => (
  <>
    <table className="w-full border-collapse">
      <thead>
        <tr className="border-b border-ink">
          <th className={HEAD} scope="col">
            Элемент
          </th>
          <th className={`${HEAD} pr-4 text-right`} scope="col">
            Вес
          </th>
          <th className={`${HEAD} w-16 text-center`} scope="col">
            {stage.in_points ? "Баллы" : "Оценка"}
          </th>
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
    <div className="max-w-2xl space-y-4 pt-6">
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
    <DocPage
      heading="Калькулятор оценки"
      hideCurrent
      pageName="Калькулятор оценки"
      parentName={page.title}
      parentTo={paths.pud(id)}
    >
      <Calculator key={page.id} page={page} />
    </DocPage>
  );
};
