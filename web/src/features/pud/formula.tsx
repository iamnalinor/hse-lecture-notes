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

/** A blocking work is tinted with its weight and has a lock. Lower than the line: tints of two lines must not touch. */
const Term = ({ term }: { readonly term: TermData }) => (
  <span
    className={`inline-flex items-center gap-1 ${term.isBlocking ? "rounded-lg bg-red/6 px-1.5 leading-6 sm:leading-7" : ""}`}
  >
    <Tex tex={termTex(term)} />
    {term.isBlocking && (
      <span className="text-red-deep">
        <LockIcon isFilled size={15} />
      </span>
    )}
  </span>
);

/** What stays on one line: a term with its bracket and the plus after it. */
const PIECE = "inline-flex items-baseline whitespace-nowrap";

/** One line, or a few even ones when it does not fit: it breaks only after a plus. */
export const Formula = ({ formula }: { readonly formula: GradeFormula }) => {
  const { around, exam, works } = formula;
  const [before, after] = around;
  return (
    <div
      aria-label={formulaText(formula)}
      className="overflow-x-auto overflow-y-hidden py-1 text-center text-body/8 text-balance text-ink sm:text-title3/9"
      role="math"
    >
      <span aria-hidden="true">
        {works.map((term, at) => (
          <span className={PIECE} key={term.name}>
            {at === 0 && before !== "" && <Tex tex={toTex(before)} />}
            <Term term={term} />
            {at === works.length - 1 && after !== "" && <Tex tex={toTex(after)} />}
            {(at < works.length - 1 || exam !== undefined) && <Plus />}
          </span>
        ))}
        {exam !== undefined && (
          <span className={PIECE}>
            <Term term={exam} />
          </span>
        )}
      </span>
    </div>
  );
};
