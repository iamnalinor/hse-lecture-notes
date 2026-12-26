import { type ReactNode, useState } from "react";
import { Link } from "react-router";

import {
  type ElementShare,
  exactMark,
  type GradedCourse,
  type GradedElement,
  markText,
  partShare,
  type Share,
} from "#web/domain/grades.ts";
import { paths } from "#web/domain/paths.ts";
import { formatTotal, formatWeight, stageKey } from "#web/domain/pud-grading.ts";
import { fillCalculator } from "#web/shared/grading/kept.ts";
import { BUTTON_SECONDARY, LINK_BUTTON } from "#web/shared/ui/button.ts";
import { CalculatorIcon, ChevronIcon } from "#web/shared/ui/icons.tsx";

import type { CourseTotal } from "./totals.ts";

const HEAD = "py-2 text-footnote font-normal text-muted";
const NUMBER = "pl-3 text-right whitespace-nowrap tabular-nums sm:pl-5";
const DASH = <span className="text-faint">–</span>;

const PartMark = ({ part }: { readonly part: GradedElement["parts"][number] }) => {
  const mark = markText(part);
  return mark === undefined ? (
    DASH
  ) : (
    <>
      <span className="text-ink">{mark}</span>
      {part.max !== undefined && part.max !== 10 && ` из ${exactMark(part.max)}`}
    </>
  );
};

/** The sheet may have marks of the works alone: their average is the mark so far, the missing ones count as zeros. */
const averageOf = (element: GradedElement, share: ElementShare | undefined): GradedElement =>
  element.low !== undefined || share?.points === undefined
    ? element
    : {
        ...element,
        high: share.points / share.weight,
        low: share.points / share.weight,
        open:
          element.parts.some((part) => part.low === undefined) ||
          [...share.partWeights.keys()].some((name) =>
            element.parts.every((part) => part.name !== name),
          ),
      };

const Mark = ({ element }: { readonly element: GradedElement }) => {
  const mark = markText(element);
  return mark === undefined ? (
    DASH
  ) : (
    <>
      {element.open && <span className="text-footnote font-normal text-muted">пока </span>}
      {element.guessed && "≈\u{A0}"}
      {mark}
    </>
  );
};

/** A cell of a row that folds: a table row has no height of its own to animate, what is in its cells has. */
const Fold = ({ children, isOpen }: { readonly children: ReactNode; readonly isOpen: boolean }) => (
  <div
    className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0"}`}
  >
    <div className="min-h-0 overflow-hidden">
      <div className="pb-2.5">{children}</div>
    </div>
  </div>
);

type PartProps = {
  readonly isOpen: boolean;
  readonly part: GradedElement["parts"][number];
  /** `undefined`: the course has no weights to show. */
  readonly share: Share | undefined;
};

/** A work inside an element: a homework, a quiz. */
const PartRow = ({ isOpen, part, share }: PartProps) => (
  <tr aria-hidden={!isOpen} className="align-baseline text-subhead text-muted tabular-nums">
    <th className="pl-5 text-left font-normal" scope="row">
      <Fold isOpen={isOpen}>{part.name}</Fold>
    </th>
    <td className={NUMBER}>
      <Fold isOpen={isOpen}>
        <PartMark part={part} />
      </Fold>
    </td>
    {share !== undefined && (
      <>
        <td className={NUMBER}>
          <Fold isOpen={isOpen}>{formatWeight(share.weight)}</Fold>
        </td>
        <td className={NUMBER}>
          <Fold isOpen={isOpen}>
            {share.points === undefined ? DASH : formatTotal(share.points)}
          </Fold>
        </td>
      </>
    )}
  </tr>
);

const NAME = "text-body font-semibold text-ink";

type NameProps = {
  readonly isOpen: boolean;
  readonly name: string;
  readonly onToggle: () => void;
};

const FoldButton = ({ isOpen, name, onToggle }: NameProps) => (
  <button
    aria-expanded={isOpen}
    className={`group -my-3 flex w-full cursor-pointer items-center gap-1.5 py-3 text-left ${NAME}`}
    onClick={onToggle}
    type="button"
  >
    {name}
    <span
      className={`shrink-0 text-faint transition-transform duration-200 group-hover:text-ink motion-reduce:transition-none ${isOpen ? "rotate-90" : ""}`}
    >
      <ChevronIcon size={16} />
    </span>
  </button>
);

type ElementProps = {
  readonly element: GradedElement;
  /** `none`: the course has no weights to show. */
  readonly share: "none" | ElementShare | undefined;
};

/** One line; its works, with a weight and points of their own, unfold under it. */
const ElementRows = ({ element, share }: ElementProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const whole = share === "none" ? undefined : share;
  const isFolding = element.parts.length > 0;
  return (
    <tbody className="border-b border-rule">
      <tr className="align-baseline">
        <th className="py-3 text-left font-normal" scope="row">
          {isFolding ? (
            <FoldButton
              isOpen={isOpen}
              name={element.name}
              onToggle={() => {
                setIsOpen(!isOpen);
              }}
            />
          ) : (
            <span className={`block ${NAME}`}>{element.name}</span>
          )}
          {element.note !== undefined && (isOpen || !isFolding) && (
            <span className="mt-0.5 block text-subhead text-pretty text-muted">{element.note}</span>
          )}
        </th>
        <td className={`${NUMBER} py-3 text-body font-semibold text-ink`}>
          <Mark element={averageOf(element, whole)} />
        </td>
        {share !== "none" && (
          <>
            <td className={`${NUMBER} py-3 text-subhead text-muted`}>
              {whole !== undefined && formatWeight(whole.weight)}
            </td>
            <td className={`${NUMBER} py-3 text-body text-ink`}>
              {whole?.points === undefined ? DASH : formatTotal(whole.points)}
            </td>
          </>
        )}
      </tr>
      {element.parts.map((part) => (
        <PartRow
          isOpen={isOpen}
          key={part.name}
          part={part}
          share={whole === undefined ? undefined : partShare(element, part, whole)}
        />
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
            key={`${course.id}/${element.name}`}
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
