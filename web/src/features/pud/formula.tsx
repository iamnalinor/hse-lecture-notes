import { Fragment, useLayoutEffect, useRef } from "react";

import { formulaText, type GradeFormula, type Term as TermData } from "#web/domain/pud-grading.ts";
import { TexMath } from "#web/shared/reader/tex-math.tsx";
import { LockIcon } from "#web/shared/ui/icons.tsx";

/** Plain text of a formula in TeX: words upright, a decimal comma without the space TeX puts after a comma. */
const toTex = (text: string): string =>
  text
    .replaceAll(", если ", String.raw`\text{, если }`)
    .replaceAll(/(?<=\d),(?=\d)/gu, "{,}")
    .replaceAll("\u{A0}%", String.raw`\,\%`)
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

const Plus = () => <Tex tex="{}+{}" />;

const termTex = ({ name, weight }: TermData): string => {
  const work = String.raw`\text{${name}}`;
  return String.raw`${toTex(weight)}\cdot ${work}`;
};

/** A blocking work is tinted together with its weight and has a lock. Stacked, the tint hangs out so that the weights line up. */
const Term = ({ term }: { readonly term: TermData }) => (
  <span
    className={`inline-flex items-center gap-1 ${
      term.isBlocking ? "rounded-lg bg-red/6 px-1.5 group-data-stacked/line:-ml-1.5" : ""
    }`}
  >
    <Tex tex={termTex(term)} />
    {term.isBlocking && (
      <span className="text-red-deep [&_rect]:fill-current">
        <LockIcon size={15} />
      </span>
    )}
  </span>
);

/**
A line, or a grid of two columns: the opening bracket and the works, each with the plus after it. The exam starts a line
of its own under the bracket. Centered over the table, at the left edge when the table is beside it.
*/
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
      className="group/line -ml-1.5 overflow-x-auto overflow-y-hidden py-1 pl-1.5 text-body/8 whitespace-nowrap text-ink sm:text-title3/9"
      data-stacked={formula.isWrapped ? "" : undefined}
      ref={ref}
      role="math"
    >
      <span
        aria-hidden="true"
        className="flex w-fit items-baseline group-data-stacked/line:grid group-data-stacked/line:grid-cols-[repeat(2,auto)] group-data-stacked/line:gap-y-1 max-lg:mx-auto"
      >
        {works.map((term, at) => (
          <Fragment key={term.name}>
            {at === 0 && before !== "" && <Tex tex={toTex(before)} />}
            <span className="col-start-2 flex items-baseline">
              <Term term={term} />
              {at === works.length - 1 && after !== "" && <Tex tex={toTex(after)} />}
              {(at < works.length - 1 || exam !== undefined) && <Plus />}
            </span>
          </Fragment>
        ))}
        {exam !== undefined && (
          <span className="col-span-2">
            <Term term={exam} />
          </span>
        )}
      </span>
    </div>
  );
};
