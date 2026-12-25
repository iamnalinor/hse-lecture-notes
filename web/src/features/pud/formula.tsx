import { useLayoutEffect, useRef } from "react";

import {
  decimal,
  formulaText,
  type GradeFormula,
  type Term as TermData,
} from "#web/domain/pud-grading.ts";
import { TexMath } from "#web/shared/reader/tex-math.tsx";
import { LockIcon } from "#web/shared/ui/icons.tsx";

/** Plain text of a formula in TeX: words upright, a decimal comma without the space TeX puts after a comma. */
const toTex = (text: string): string =>
  text
    .replaceAll(", если ", String.raw`\text{, если }`)
    .replaceAll(/(?<=\d),(?=\d)/gu, "{,}")
    .replaceAll("·", String.raw`\cdot `)
    .replaceAll("≥", String.raw`{}\geqslant `);

/**
Either the whole formula is on one line, or every term has its own: `data-stacked` on the line. The syllabus wraps long
formulas (`wrap`), the rest wrap only where they do not fit: measured unstacked, and again when the column changes width
or a font loads.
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

const Tex = ({ tex }: { readonly tex: string }) => <TexMath display={false} tex={tex} />;

const PLUS = "{}+{}";

type TermProps = {
  /** What stands before and after the work: the share of the sum in brackets. */
  readonly after?: string;
  readonly before?: string;
  readonly isLast: boolean;
  readonly term: TermData;
};

/**
A blocking work is tinted together with its weight and has a lock. In a column of terms the pluses stand one under
another, so the last term keeps the place of a plus.
*/
const Term = ({ after = "", before = "", isLast, term }: TermProps) => (
  <span className="flex items-baseline">
    {before !== "" && <Tex tex={toTex(before)} />}
    <span
      className={
        term.isBlocking ? "inline-flex items-center gap-1 rounded-lg bg-red/6 px-1.5" : undefined
      }
    >
      <Tex tex={String.raw`${toTex(decimal(term.weight))}\cdot \text{${term.name}}`} />
      {term.isBlocking && (
        <span className="text-red-deep">
          <LockIcon size={15} />
        </span>
      )}
    </span>
    {after !== "" && <Tex tex={toTex(after)} />}
    <span className={isLast ? "invisible hidden group-data-stacked/line:inline" : undefined}>
      <Tex tex={PLUS} />
    </span>
  </span>
);

export const Formula = ({ formula }: { readonly formula: GradeFormula }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(
    () => (ref.current === null || formula.isWrapped ? undefined : watchLine(ref.current)),
    // The terms change with the exam checkbox and the semester.
    [formula],
  );
  const { around, exam, works } = formula;
  const [before, after] = around;
  return (
    <div
      aria-label={formulaText(formula)}
      className="group/line overflow-x-auto overflow-y-hidden py-1 text-body/8 whitespace-nowrap text-ink sm:text-title3/9"
      data-stacked={formula.isWrapped ? "" : undefined}
      key={formula.isWrapped ? "wrapped" : "measured"}
      ref={ref}
      role="math"
    >
      <span
        aria-hidden="true"
        className="mx-auto flex w-fit items-baseline group-data-stacked/line:flex-col group-data-stacked/line:items-end group-data-stacked/line:gap-y-1"
      >
        {works.map((term, at) => (
          <Term
            after={at === works.length - 1 ? after : ""}
            before={at === 0 ? before : ""}
            isLast={exam === undefined && at === works.length - 1}
            key={term.name}
            term={term}
          />
        ))}
        {exam !== undefined && <Term isLast term={exam} />}
      </span>
    </div>
  );
};
