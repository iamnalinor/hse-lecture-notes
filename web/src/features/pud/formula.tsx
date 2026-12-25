import { useLayoutEffect, useRef } from "react";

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

const Tex = ({ tex }: { readonly tex: string }) => <TexMath display={false} tex={tex} />;

const Plus = () => <Tex tex="{}+{}" />;

const termTex = ({ name, weight }: TermData): string =>
  String.raw`${toTex(weight)}\cdot \text{${name}}`;

/** A blocking work is tinted together with its weight and has a lock. */
const Term = ({ term }: { readonly term: TermData }) => (
  <span
    className={`inline-flex items-center gap-1 ${term.isBlocking ? "rounded-lg bg-red/6 px-1.5" : ""}`}
  >
    <Tex tex={termTex(term)} />
    {term.isBlocking && (
      <span className="text-red-deep">
        <LockIcon isFilled size={15} />
      </span>
    )}
  </span>
);

/**
Marks the terms that start a new line: such a term repeats the plus, as formulas are broken in Russian texts. The
repeated plus takes room, so the lines are settled one by one: a marked term keeps its place, and the rest flow after it.
*/
const markLineStarts = (line: HTMLElement): void => {
  const terms = [...line.querySelectorAll<HTMLElement>(":scope [data-term]")];
  for (const { dataset } of terms) {
    delete dataset["starts"];
  }
  let lineBottom = Infinity;
  for (const term of terms) {
    if (term.getBoundingClientRect().top >= lineBottom) {
      term.dataset["starts"] = "";
    }
    lineBottom = term.getBoundingClientRect().bottom;
  }
};

/** Again when the column changes width or a font loads. */
const watchLine = (line: HTMLElement): (() => void) => {
  const update = () => {
    markLineStarts(line);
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

/**
One line, or a few even ones when it does not fit: it breaks only at a plus. Centered over the table, at the left edge
when the table is beside it.
*/
export const Formula = ({ formula }: { readonly formula: GradeFormula }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(
    () => (ref.current === null ? undefined : watchLine(ref.current)),
    // The terms change with the exam checkbox and the semester.
    [formula],
  );
  const { around, exam, works } = formula;
  const [before, after] = around;
  const terms = exam === undefined ? works : [...works, exam];
  return (
    <div
      aria-label={formulaText(formula)}
      className="overflow-x-auto overflow-y-hidden py-1 text-body/8 text-balance text-ink max-lg:text-center sm:text-title3/9"
      ref={ref}
      role="math"
    >
      <span aria-hidden="true">
        {terms.map((term, at) => (
          <span className="group/term" data-term="" key={term.name}>
            <br className="hidden group-data-starts/term:inline" />
            <span className="inline-flex items-baseline whitespace-nowrap">
              {at > 0 && (
                <span className="hidden group-data-starts/term:inline">
                  <Tex tex="+\;" />
                </span>
              )}
              {at === 0 && before !== "" && <Tex tex={toTex(before)} />}
              <Term term={term} />
              {at === works.length - 1 && after !== "" && <Tex tex={toTex(after)} />}
              {at < terms.length - 1 && <Plus />}
            </span>
          </span>
        ))}
      </span>
    </div>
  );
};
