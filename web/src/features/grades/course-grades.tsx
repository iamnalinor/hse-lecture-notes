import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";

import { pudPageQuery } from "#web/api/queries.ts";
import {
  accumulate,
  type AccumulatedGrade,
  type GradedCourse,
  type GradedElement,
  markText,
} from "#web/domain/grades.ts";
import { paths } from "#web/domain/paths.ts";
import { formatPoints, formatWeight, stageKey } from "#web/domain/pud-grading.ts";
import { fillCalculator } from "#web/shared/grading/kept.ts";
import { BUTTON_SECONDARY, LINK_BUTTON } from "#web/shared/ui/button.ts";
import { CalculatorIcon } from "#web/shared/ui/icons.tsx";

const Parts = ({ parts }: Pick<GradedElement, "parts">) => (
  <ul className="flex flex-wrap gap-1.5 pb-3">
    {parts.map((part) => {
      const mark = markText(part);
      return (
        <li
          className="flex items-baseline gap-1.5 rounded-md bg-wash px-2 py-0.5 text-footnote whitespace-nowrap text-muted tabular-nums"
          key={part.name}
        >
          {part.name}
          <span className={mark === undefined ? "text-faint" : "font-semibold text-ink"}>
            {mark ?? "нет"}
          </span>
          {mark !== undefined &&
            part.max !== undefined &&
            part.max !== 10 &&
            `из ${String(part.max)}`}
        </li>
      );
    })}
  </ul>
);

const NUMBER = "py-2.5 pl-3 text-right align-baseline whitespace-nowrap tabular-nums";

type Share = ReturnType<AccumulatedGrade["byElement"]["get"]>;

const Mark = ({ element }: { readonly element: GradedElement }) => {
  const mark = markText(element);
  if (mark === undefined) {
    return <td className={`${NUMBER} text-body font-semibold text-faint`}>–</td>;
  }
  return (
    <td className={`${NUMBER} text-body font-semibold text-ink`}>
      {element.open && <span className="text-footnote font-normal text-muted">пока </span>}
      {element.guessed && "≈\u{A0}"}
      {mark}
    </td>
  );
};

/** What the element weighs in the grade and what its mark adds. */
const ShareCells = ({ share }: { readonly share: Share }) => {
  const points = share?.points;
  return (
    <>
      <td className={`${NUMBER} text-footnote text-muted`}>
        {share !== undefined && formatWeight(share.weight)}
      </td>
      <td className={`${NUMBER} text-subhead ${points === undefined ? "text-faint" : "text-ink"}`}>
        {points === undefined ? "–" : formatPoints(points)}
      </td>
    </>
  );
};

type ElementProps = {
  readonly element: GradedElement;
  readonly share: Share;
  readonly shouldShowShare: boolean;
};

const Element = ({ element, share, shouldShowShare }: ElementProps) => {
  const { name, note, parts } = element;
  return (
    <tbody className="border-t border-rule">
      <tr>
        <th
          className="py-2.5 text-left align-baseline text-body/snug font-semibold text-ink"
          scope="row"
        >
          {name}
        </th>
        <Mark element={element} />
        {shouldShowShare && <ShareCells share={share} />}
      </tr>
      {(parts.length > 0 || note !== undefined) && (
        <tr>
          <td colSpan={shouldShowShare ? 4 : 2}>
            {note !== undefined && (
              <p className="-mt-1 pb-2.5 text-footnote text-pretty text-muted">{note}</p>
            )}
            {parts.length > 0 && <Parts parts={parts} />}
          </td>
        </tr>
      )}
    </tbody>
  );
};

const HEAD = "pb-1.5 pl-3 text-right text-footnote font-normal text-muted";

const UPDATED = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  month: "long",
  timeZone: "Europe/Moscow",
});

const CalculatorLink = ({
  course: { calculator, id, title },
}: {
  readonly course: GradedCourse;
}) => (
  <Link
    aria-label={`В калькулятор: ${title}`}
    className={BUTTON_SECONDARY}
    onClick={() => {
      const { isExamTaken, marks, modules } = calculator;
      fillCalculator(id, { isExamTaken, marks, stage: stageKey({ modules }) });
    }}
    to={paths.calculator(id)}
  >
    <CalculatorIcon size={17} />В калькулятор
  </Link>
);

type NoWeightsProps = { readonly error: Error | null; readonly onRetry: () => void };

/** Instead of the accumulated grade; nothing while the formula is being loaded. */
const NoWeights = ({ error, onRetry }: NoWeightsProps) =>
  error !== null && (
    <p className="mt-2 text-subhead text-muted" role="alert">
      Не удалось загрузить веса работ, поэтому накопленной оценки нет. {error.message}{" "}
      <button className={LINK_BUTTON} onClick={onRetry} type="button">
        Повторить
      </button>
    </p>
  );

export const CourseGrades = ({ course }: { readonly course: GradedCourse }) => {
  // The formula is on the site already. Without it the marks are shown alone.
  const {
    data: pud,
    error,
    refetch,
  } = useQuery({ ...pudPageQuery(course.id), enabled: course.hasTotal, throwOnError: false });
  const stage = pud?.grading.find(
    (item) => stageKey(item) === stageKey({ modules: course.calculator.modules }),
  );
  const grade =
    stage !== undefined && course.hasTotal ? accumulate(stage, course.calculator) : undefined;
  return (
    <section aria-labelledby={`grades-${course.id}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5">
        <h2 className="text-title2 font-bold tracking-tight text-ink" id={`grades-${course.id}`}>
          {course.title}
        </h2>
        <CalculatorLink course={course} />
      </div>
      {course.note !== undefined && (
        <p className="mb-3 text-subhead text-pretty text-muted">{course.note}</p>
      )}
      {/* Fixed widths: the columns of all courses are on the same lines. */}
      <table className="w-full table-fixed border-collapse">
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Работа</span>
            </th>
            <th className={`${HEAD} ${grade === undefined ? "w-40" : "w-24 sm:w-32"}`} scope="col">
              Оценка
            </th>
            {grade !== undefined && (
              <>
                <th className={`${HEAD} w-16 sm:w-24`} scope="col">
                  Вес
                </th>
                <th className={`${HEAD} w-16 sm:w-24`} scope="col">
                  Вклад
                </th>
              </>
            )}
          </tr>
        </thead>
        {course.elements.map((element) => (
          <Element
            element={element}
            key={element.name}
            share={grade?.byElement.get(element.name)}
            shouldShowShare={grade !== undefined}
          />
        ))}
        {grade !== undefined && (
          <tfoot className="border-t-2 border-ink">
            <tr>
              <th
                className="py-3 text-left text-body font-semibold text-ink"
                colSpan={3}
                scope="row"
              >
                Накоплено
              </th>
              <td className={`${NUMBER} text-title3 font-bold text-ink`}>
                {formatPoints(grade.sum)}
              </td>
            </tr>
          </tfoot>
        )}
      </table>
      {course.hasTotal && grade === undefined && (
        <NoWeights error={error} onRetry={() => void refetch()} />
      )}
      <p className="mt-1 text-footnote text-muted">Обновлено {UPDATED.format(course.updatedAt)}</p>
    </section>
  );
};
