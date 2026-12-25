import { useLayoutEffect, useRef } from "react";

import {
  decimal,
  formulaText,
  type GradeFormula,
  type Term as TermData,
} from "#web/domain/pud-grading.ts";
import { TexMath } from "#web/shared/reader/tex-math.tsx";

/** `0.105` → `0{,}105`: a decimal comma without the space TeX puts after a comma. */
const texNumber = (value: number): string => decimal(value).replace(",", "{,}");

/**
Either the whole formula is on one line, or every term has its own: `data-stacked` on the line. Measured unstacked;
measured again when the column changes width or a font loads.
*/
const place = (line: HTMLElement): void => {
  const { dataset } = line;
  delete dataset["stacked"];
  if (line.scrollWidth > line.clientWidth) {
    dataset["stacked"] = "";
  }
};

const watchLine = (line: HTMLElement): (() => void) => {
  const update = () => {
    place(line);
  };
  update();
  const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(update);
  observer?.observe(line);
  // `document.fonts` is missing in some embedded browsers: the line then keeps its first layout.
  const fonts = "fonts" in document ? document.fonts : undefined;
  fonts?.addEventListener("loadingdone", update);
  return () => {
    observer?.disconnect();
    fonts?.removeEventListener("loadingdone", update);
  };
};

/** A blocking work is tinted together with its weight. */
const Term = ({ isLast, term }: { readonly isLast: boolean; readonly term: TermData }) => {
  const weight = term.weight === undefined ? "" : String.raw`${texNumber(term.weight)}\cdot `;
  return (
    <span className="flex items-baseline">
      <span
        className={
          term.isBlocking
            ? "rounded-md bg-red/6 px-1.5 text-red-deep group-data-stacked/line:-ml-1.5"
            : ""
        }
      >
        <TexMath display={false} tex={String.raw`${weight}\text{${term.name}}`} />
      </span>
      {!isLast && <TexMath display={false} tex={String.raw`\;+`} />}
    </span>
  );
};

export const Formula = ({ formula }: { readonly formula: GradeFormula }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(
    () => (ref.current === null ? undefined : watchLine(ref.current)),
    // The terms change with the exam checkbox and the semester.
    [formula],
  );
  return (
    <div
      aria-label={formulaText(formula)}
      className="group/line flex items-baseline gap-x-2 overflow-x-auto overflow-y-hidden py-0.5 text-subhead/8 whitespace-nowrap text-ink sm:text-body/9"
      ref={ref}
      role="math"
    >
      <span aria-hidden="true" className="contents">
        <TexMath display={false} tex={String.raw`\text{${formula.name}}=`} />
        <span className="flex gap-x-2 group-data-stacked/line:flex-col group-data-stacked/line:gap-y-1">
          {formula.terms.map((term, at) => (
            <Term isLast={at === formula.terms.length - 1} key={term.name} term={term} />
          ))}
        </span>
      </span>
    </div>
  );
};
