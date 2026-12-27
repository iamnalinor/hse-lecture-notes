import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";

import type { PudPage, PudStage } from "#web/domain/pud.ts";

import { pudIndexQuery, usePudPage } from "#web/api/queries.ts";
import { notFound } from "#web/api/use-course.ts";
import { CALCULATOR_TITLE } from "#web/domain/grades.ts";
import { paths } from "#web/domain/paths.ts";
import {
  type CalculatedGrade,
  calculateGrade,
  fieldMark,
  type MarkField,
  markFields,
  type Marks,
  pointsOf,
} from "#web/domain/pud-calculator.ts";
import {
  formatFieldMark,
  formatTotal,
  formatWeight,
  type GradeRow,
  gradeRows,
  stageKey,
} from "#web/domain/pud-grading.ts";
import { BlockingLock } from "#web/shared/grading/blocking-tag.tsx";
import { useKeptMarks } from "#web/shared/grading/kept.ts";
import { ExamCheckbox, SemesterPicker, usePickedStage } from "#web/shared/grading/stage-picker.tsx";
import { BUTTON_SECONDARY } from "#web/shared/ui/button.ts";
import { DocumentByline } from "#web/shared/ui/document-byline.tsx";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";
import { PudLink } from "#web/shared/ui/pud-link.tsx";
import { useBrowserValue } from "#web/shared/ui/use-browser-value.ts";
import { useHasChanged } from "#web/shared/ui/use-has-changed.ts";

import { CoursePicker } from "./course-picker.tsx";
import { MarkControl } from "./mark-control.tsx";

/** Works counted in points have maximums of their own: «из 2,9». */
const Max = ({ field }: { readonly field: MarkField | undefined }) =>
  field !== undefined &&
  field.inputMax !== 10 && (
    <span className="text-footnote font-normal whitespace-nowrap text-muted">
      из {formatFieldMark(field.inputMax)}
    </span>
  );

/**
On a phone the slider takes a line of its own under the name and the numbers. The padding of a row stays
on every screen: a field is as tall as a row without it on a touch screen, and the fields of neighbouring
rows then touch.
*/
const ROW =
  "grid grid-cols-[minmax(0,1fr)_3.75rem_2.5rem_3rem] items-center gap-x-3 gap-y-1 py-1.5 sm:grid-cols-[minmax(0,1fr)_14rem_3.75rem_2.5rem_3rem] sm:gap-x-4";

type Setting = {
  readonly marks: Marks;
  readonly onSet: (key: string, mark: number | undefined) => void;
};

const Weight = ({ weight }: { readonly weight: number }) => (
  <span className="text-right text-footnote font-normal whitespace-nowrap text-muted tabular-nums">
    <span className="sr-only">вес </span>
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
    const mark = fieldMark(field, marks);
    return (
      <>
        <MarkControl
          isWhole={field.isRounded}
          label={
            field.inputMax === 10 ? label : `${label}, максимум ${formatFieldMark(field.inputMax)}`
          }
          mark={mark}
          max={field.inputMax}
          onSet={(next) => {
            onSet(field.key, next);
          }}
        />
        <Weight weight={field.weight} />
        <span
          className={`text-right text-subhead tabular-nums ${mark === undefined ? "text-faint" : "text-ink"}`}
          title="Вклад в итог"
        >
          <span className="sr-only">вклад в итог </span>
          {formatTotal(pointsOf(field, mark ?? 0))}
        </span>
      </>
    );
  };
  const head = (
    <span className={`${NAME} text-body font-semibold`}>
      {row.name}
      {row.threshold !== undefined && <BlockingLock threshold={row.threshold} />}
      {row.parts.length === 0 && <Max field={fields[0]} />}
      {row.isRounded && (
        <span className="text-footnote font-normal whitespace-nowrap text-muted">до целого</span>
      )}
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

/** «Неуд», «удовл», «хор», «отл». Red too for a sum that does not become the grade. */
const colorOf = ({ isFailed, rounded }: CalculatedGrade): string => {
  if (isFailed || rounded < 4) {
    return "text-red";
  }
  if (rounded < 6) {
    return "text-org";
  }
  return rounded < 8 ? "text-def" : "text-ex";
};

/** The sum under the column of points. Stays at the bottom of the screen while the works scroll. */
const Result = ({
  grade,
  note,
}: {
  readonly note: string | undefined;
  readonly grade: CalculatedGrade | undefined;
}) => (
  <output className="sticky bottom-0 flex min-h-16 items-center justify-between gap-4 border-t-2 border-ink bg-paper py-3">
    <span>
      <span className="text-title3 font-semibold text-ink">Итог</span>
      {note !== undefined && <span className="block text-footnote text-muted">{note}</span>}
    </span>
    <span
      className={`text-title1 font-bold tracking-tight tabular-nums ${grade === undefined ? "text-ink" : colorOf(grade)}`}
    >
      {formatTotal(grade?.value ?? 0)}
      {grade?.isFailed === true && <span className="sr-only">, не засчитывается</span>}
    </span>
  </output>
);

/** Everything that belongs to one course: remounted with it (the keyed wrapper), so no mark or typed text leaks into another. */
const Calculator = ({ page }: { readonly page: PudPage }) => {
  const [marksByStage, setMark] = useKeptMarks(page.id);
  const picked = usePickedStage(page);
  const isReady = useBrowserValue(() => true, false);
  const { isExamTaken, stage } = picked;
  if (stage === undefined) {
    return null;
  }
  const key = stageKey(stage);
  const marks = marksByStage[key] ?? {};
  const onSet = (field: string, mark: number | undefined) => {
    setMark(key, field, mark);
  };
  return (
    <>
      {/* Before the script runs a choice would change nothing. */}
      <fieldset className="my-4 flex min-w-0 flex-wrap items-center gap-3" disabled={!isReady}>
        <SemesterPicker page={page} picked={picked} />
        <ExamCheckbox picked={picked} />
      </fieldset>
      {/* The key: a field keeps the text being typed, and semesters have works with the same names. */}
      <ul className="divide-y divide-rule border-t border-rule" key={key}>
        {gradeRows(stage, isExamTaken).map((row) => (
          <Work key={row.name} marks={marks} onSet={onSet} row={row} stage={stage} />
        ))}
      </ul>
      <Result grade={calculateGrade(stage, isExamTaken, marks)} note={stage.calculator_note} />
    </>
  );
};

export const Component = () => {
  const id = useParams()["pudId"] ?? "";
  const indexQuery = useQuery(pudIndexQuery);
  const index = indexQuery.data;
  if (index?.every((entry) => entry.id !== id || !entry.hasGrading) === true) {
    notFound();
  }
  const page = usePudPage(id);
  const isSwitched = useHasChanged(page.id);
  useDocumentTitle(`${page.title} · Калькулятор оценки`);

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <nav aria-label="Навигация" className="flex items-center pt-6 lg:pt-12">
        <DocumentByline parentName={CALCULATOR_TITLE} parentTo={paths.calculator()} />
      </nav>
      {/* The heading stays when the course changes: the picker keeps the focus. */}
      <div className="mt-4 flex items-center justify-between gap-4 sm:mt-5">
        <CoursePicker
          courses={index?.filter((entry) => entry.hasGrading)}
          error={indexQuery.error}
          isLoading={indexQuery.isPending || indexQuery.isFetching}
          isSwitched={isSwitched}
          onRetry={() => {
            void indexQuery.refetch();
          }}
          picked={page}
        />
        <PudLink className={`${BUTTON_SECONDARY} shrink-0`} to={paths.pud(page.id)}>
          ПУД
        </PudLink>
      </div>
      <div data-fade-in={isSwitched ? "" : undefined} key={page.id}>
        <Calculator page={page} />
      </div>
    </div>
  );
};
