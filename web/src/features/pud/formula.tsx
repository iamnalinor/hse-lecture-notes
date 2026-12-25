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

/** A blocking work is tinted together with its weight and has a lock. */
const Term = ({ after, term }: { readonly after: string; readonly term: TermData }) => (
  <span className="flex items-baseline">
    <span
      className={
        term.isBlocking
          ? "inline-flex items-center gap-1 rounded-lg bg-red/6 px-1.5 group-data-stacked/line:-ml-1.5"
          : ""
      }
    >
      <Tex tex={String.raw`${toTex(decimal(term.weight))}\cdot \text{${term.name}}`} />
      {term.isBlocking && (
        <span className="text-red-deep">
          <LockIcon size={18} />
        </span>
      )}
    </span>
    {after !== "" && <Tex tex={after} />}
  </span>
);

const PLUS = "{}+{}";
const LINES =
  "flex items-baseline group-data-stacked/line:flex-col group-data-stacked/line:items-start group-data-stacked/line:gap-y-1";

export const Formula = ({ formula }: { readonly formula: GradeFormula }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(
    () => (ref.current === null || formula.isWrapped ? undefined : watchLine(ref.current)),
    // The terms change with the exam checkbox and the semester.
    [formula],
  );
  const { around, exam, works } = formula;
  const [before, after] = around;
  const end = `${toTex(after)}${exam === undefined ? "" : PLUS}`;
  return (
    <div
      aria-label={formulaText(formula)}
      className="group/line -mx-1.5 overflow-x-auto overflow-y-hidden px-1.5 py-1 text-title3/9 whitespace-nowrap text-ink sm:text-[28px]/12"
      data-stacked={formula.isWrapped ? "" : undefined}
      key={formula.isWrapped ? "wrapped" : "measured"}
      ref={ref}
      role="math"
    >
      <span aria-hidden="true" className={LINES}>
        <span className="flex items-baseline">
          {before !== "" && <Tex tex={toTex(before)} />}
          <span className={LINES}>
            {works.map((term, at) => (
              <Term after={at === works.length - 1 ? end : PLUS} key={term.name} term={term} />
            ))}
          </span>
        </span>
        {exam !== undefined && <Term after="" term={exam} />}
      </span>
    </div>
  );
};
