import { Fragment, type ReactNode, useState } from "react";
import { Link } from "react-router";

import {
  type ElementShare,
  exactMark,
  type GradedCourse,
  type GradedElement,
  type GradedPart,
  gradeText,
  markText,
  partShare,
  pointsText,
  type Share,
} from "#web/domain/grades.ts";
import { paths } from "#web/domain/paths.ts";
import { formatWeight, stageKey } from "#web/domain/pud-grading.ts";
import { fillCalculator } from "#web/shared/grading/kept.ts";
import { BUTTON_SECONDARY, LINK_BUTTON } from "#web/shared/ui/button.ts";
import { Hint } from "#web/shared/ui/hint.tsx";
import { CalculatorIcon, ChevronIcon } from "#web/shared/ui/icons.tsx";

import type { CourseTotal } from "./totals.ts";

const HEAD = "py-2 text-footnote font-normal text-muted";
const NUMBER = "pl-3 text-right whitespace-nowrap tabular-nums sm:pl-5";
const UNKNOWN = <span className="text-footnote font-normal text-muted">нет данных</span>;
const DASH = <span className="text-faint">–</span>;

type MarkProps = {
  /** Points out of something other than ten are a count. */
  readonly format?: (mark: number) => string;
  readonly mark: Pick<GradedElement, "cases" | "high" | "low">;
};

/** A mark that depends on something is underlined with dots and says on what. */
const MarkValue = ({ format = gradeText, mark }: MarkProps) => {
  const text = markText(mark, format);
  return text === undefined || mark.cases.length === 0 ? (
    (text ?? DASH)
  ) : (
    <Hint
      className="underline decoration-muted decoration-dotted decoration-2 underline-offset-4 after:absolute after:-inset-2"
      tip={
        <span className="grid grid-cols-[auto_auto] gap-x-4 gap-y-1">
          {mark.cases.map((item) => (
            <Fragment key={item.when}>
              <span>{item.when}</span>{" "}
              <span className="text-right font-semibold whitespace-nowrap tabular-nums">
                {format(item.mark)}
              </span>{" "}
            </Fragment>
          ))}
        </span>
      }
    >
      {text}
    </Hint>
  );
};

const PartMark = ({ part }: { readonly part: GradedPart }) => (
  <>
    <span className="text-ink">
      <MarkValue format={part.max === 10 ? gradeText : exactMark} mark={part} />
    </span>
    {part.low !== undefined &&
      part.max !== undefined &&
      part.max !== 10 &&
      ` из ${exactMark(part.max)}`}
  </>
);

/** The sheet may have marks of the works alone: their average is the mark, the missing ones count as zeros. */
const averageOf = (element: GradedElement, share: ElementShare | undefined): GradedElement =>
  element.low !== undefined || share?.points === undefined
    ? element
    : {
        ...element,
        high: share.points.high / share.weight,
        low: share.points.low / share.weight,
      };

const Mark = ({ element }: { readonly element: GradedElement }) =>
  element.unknown ? (
    UNKNOWN
  ) : (
    <>
      {element.guessed && element.low !== undefined && "≈\u{A0}"}
      <MarkValue mark={element} />
    </>
  );

type FoldProps = { readonly children: ReactNode; readonly isOpen: boolean };

/** What folds in a cell: a table row has no height of its own to animate, what is in its cells has. */
const Fold = ({ children, isOpen }: FoldProps) => (
  <div
    className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0"}`}
    inert={!isOpen}
  >
    <div className="min-h-0 overflow-y-clip">{children}</div>
  </div>
);

const PartFold = ({ children, isOpen }: FoldProps) => (
  <Fold isOpen={isOpen}>
    <div className="pb-2.5">{children}</div>
  </Fold>
);

type PartProps = {
  readonly isOpen: boolean;
  readonly isUnknown: boolean;
  readonly part: GradedPart;
  /** `undefined`: the course has no weights to show. */
  readonly share: Share | undefined;
};

/** A work inside an element: a homework, a quiz. */
const PartRow = ({ isOpen, isUnknown, part, share }: PartProps) => (
  <tr aria-hidden={!isOpen} className="align-baseline text-subhead text-muted tabular-nums">
    <th className="pl-5 text-left font-normal" scope="row">
      <PartFold isOpen={isOpen}>{part.name}</PartFold>
    </th>
    <td className={NUMBER}>
      <PartFold isOpen={isOpen}>{isUnknown ? UNKNOWN : <PartMark part={part} />}</PartFold>
    </td>
    {share !== undefined && (
      <>
        <td className={NUMBER}>
          <PartFold isOpen={isOpen}>
            {/* Without a line of text the row would be aligned by the bottom of the empty cell and grow. */}
            {share.weight === undefined ? "\u{A0}" : formatWeight(share.weight)}
          </PartFold>
        </td>
        <td className={NUMBER}>
          <PartFold isOpen={isOpen}>
            {share.points === undefined ? DASH : pointsText(share.points)}
          </PartFold>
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
          {element.note !== undefined && (
            <Fold isOpen={isOpen || !isFolding}>
              <p className="pt-0.5 text-subhead text-pretty text-muted">{element.note}</p>
            </Fold>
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
              {whole?.points === undefined ? DASH : pointsText(whole.points)}
            </td>
          </>
        )}
      </tr>
      {element.parts.map((part) => (
        <PartRow
          isOpen={isOpen}
          isUnknown={element.unknown}
          key={part.name}
          part={part}
          share={whole === undefined ? undefined : partShare(element, part, whole)}
        />
      ))}
    </tbody>
  );
};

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
            {/* Takes all the width left, so that a note unfolding in it does not move the numbers. */}
            <th className={`${HEAD} w-full text-left`} scope="col">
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
              <th className="pt-3 text-left text-body font-semibold text-ink" scope="row">
                Накоплено
              </th>
              <td className={`${NUMBER} pt-3 text-title3 font-bold text-ink`} colSpan={3}>
                {grade.isGuessed && "≈\u{A0}"}
                {pointsText(grade.sum)}
              </td>
            </tr>
          </tfoot>
        )}
      </table>
      {grade === undefined && <NoWeights total={total} />}
    </section>
  );
};
