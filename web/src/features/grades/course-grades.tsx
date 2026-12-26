import { Link } from "react-router";

import { exactMark, type GradedCourse, type GradedElement, markText } from "#web/domain/grades.ts";
import { paths } from "#web/domain/paths.ts";
import { formatPoints, formatTotal, formatWeight, stageKey } from "#web/domain/pud-grading.ts";
import { fillCalculator } from "#web/shared/grading/kept.ts";
import { BUTTON_SECONDARY, LINK_BUTTON } from "#web/shared/ui/button.ts";
import { CalculatorIcon } from "#web/shared/ui/icons.tsx";

import type { CourseTotal, Share } from "./totals.ts";

const HEAD = "py-2 text-footnote font-normal text-muted";
const NUMBER = "pl-3 text-right whitespace-nowrap tabular-nums sm:pl-5";
const DASH = <span className="text-faint">–</span>;

const Mark = ({ element }: { readonly element: GradedElement }) => {
  const mark = markText(element);
  if (mark === undefined) {
    // An element made of parts has its marks in their rows.
    return element.parts.length > 0 ? null : DASH;
  }
  return (
    <>
      {element.open && <span className="text-footnote font-normal text-muted">пока </span>}
      {element.guessed && "≈\u{A0}"}
      {mark}
    </>
  );
};

/** A mark inside an element: a homework, a part of a test. */
const PartRow = ({ part }: { readonly part: GradedElement["parts"][number] }) => {
  const mark = markText(part);
  return (
    <tr className="align-baseline text-subhead text-muted tabular-nums">
      <th className="pb-2.5 pl-5 text-left font-normal" scope="row">
        {part.name}
      </th>
      <td className={`${NUMBER} pb-2.5`}>
        {mark === undefined ? (
          DASH
        ) : (
          <>
            <span className="text-ink">{mark}</span>
            {part.max !== undefined && part.max !== 10 && ` из ${exactMark(part.max)}`}
          </>
        )}
      </td>
    </tr>
  );
};

type ElementProps = {
  readonly element: GradedElement;
  /** `undefined`: the course has no weights to show. */
  readonly share: "none" | Share;
};

const ElementRows = ({ element, share }: ElementProps) => {
  const points = share === "none" ? undefined : share?.points;
  return (
    <tbody className="border-b border-rule">
      <tr className="align-baseline">
        <th className="py-3 text-left font-normal" scope="row">
          <span className="block text-body font-semibold text-ink">{element.name}</span>
          {element.note !== undefined && (
            <span className="mt-0.5 block text-subhead text-pretty text-muted">{element.note}</span>
          )}
        </th>
        <td className={`${NUMBER} py-3 text-body font-semibold text-ink`}>
          <Mark element={element} />
        </td>
        {share !== "none" && (
          <>
            <td className={`${NUMBER} py-3 text-subhead text-muted`}>
              {share !== undefined && formatWeight(share.weight)}
            </td>
            <td className={`${NUMBER} py-3 text-body text-ink`}>
              {points === undefined ? DASH : formatPoints(points)}
            </td>
          </>
        )}
      </tr>
      {element.parts.map((part) => (
        <PartRow key={part.name} part={part} />
      ))}
    </tbody>
  );
};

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
    className={`${BUTTON_SECONDARY} hit-44 relative shrink-0`}
    onClick={() => {
      const { isExamTaken, marks, modules } = calculator;
      fillCalculator(id, { isExamTaken, marks, stage: stageKey({ modules }) });
    }}
    to={paths.calculator(id)}
  >
    <CalculatorIcon size={17} />В калькулятор
  </Link>
);

/** Instead of the accumulated grade; nothing while the formula is being loaded. */
const NoWeights = ({ total }: { readonly total: CourseTotal }) =>
  total.error !== null && (
    <p className="mt-3 text-subhead text-muted" role="alert">
      Не удалось загрузить веса работ, поэтому накопленной оценки нет. {total.error.message}{" "}
      <button className={LINK_BUTTON} onClick={total.retry} type="button">
        Повторить
      </button>
    </p>
  );

type Props = { readonly course: GradedCourse; readonly total: CourseTotal };

export const CourseGrades = ({ course, total }: Props) => {
  const { grade } = total;
  return (
    <section aria-labelledby={`grades-${course.id}`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
        <h2
          className="text-title2 font-bold tracking-tight text-balance text-ink"
          id={`grades-${course.id}`}
        >
          {course.title}
        </h2>
        <CalculatorLink course={course} />
      </div>
      {course.note !== undefined && (
        <p className="mb-4 max-w-prose text-subhead text-pretty text-muted">{course.note}</p>
      )}
      <table
        className={`w-full border-collapse ${grade === undefined ? "" : "[&>tbody:last-of-type]:border-b-0"}`}
      >
        <thead>
          <tr className="border-b border-ink/80">
            <th className={`${HEAD} text-left`} scope="col">
              Работа
            </th>
            <th className={`${HEAD} pl-3 text-right sm:pl-5`} scope="col">
              Оценка
            </th>
            {grade !== undefined && (
              <>
                <th className={`${HEAD} pl-3 text-right sm:pl-5`} scope="col">
                  Вес
                </th>
                <th className={`${HEAD} pl-3 text-right sm:pl-5`} scope="col">
                  Вклад
                </th>
              </>
            )}
          </tr>
        </thead>
        {course.elements.map((element) => (
          <ElementRows
            element={element}
            key={element.name}
            share={grade === undefined ? "none" : grade.byElement.get(element.name)}
          />
        ))}
        {grade !== undefined && (
          <tfoot className="border-t border-ink/80">
            <tr className="align-baseline">
              <th
                className="pt-3 text-left text-body font-semibold text-ink"
                colSpan={3}
                scope="row"
              >
                Накоплено
              </th>
              <td className={`${NUMBER} pt-3 text-title3 font-bold text-ink`}>
                {formatTotal(grade.sum)}
              </td>
            </tr>
          </tfoot>
        )}
      </table>
      {course.hasTotal && grade === undefined && <NoWeights total={total} />}
      <p className="mt-6 text-footnote text-muted">Обновлено {UPDATED.format(course.updatedAt)}</p>
    </section>
  );
};
