import { type PudStage, stageFormulas } from "#web/domain/pud.ts";
import { TexMath } from "#web/shared/reader/tex-math.tsx";

/** The cases of the count (with the exam, exempt, accumulated) when the weights alone do not show it. */
export const Formulas = ({ stage }: { readonly stage: PudStage }) =>
  stage.formulas.length > 0 && (
    <dl className="mt-6 space-y-4">
      {stageFormulas(stage).map((formula) => (
        <div key={formula.label}>
          <dt className="text-subhead font-semibold text-ink">{formula.label}</dt>
          <dd className="overflow-x-auto overflow-y-hidden text-ink [&_.katex-display]:my-2 [&_.katex-display]:text-left">
            <TexMath display tex={formula.tex} />
            {formula.when !== undefined && (
              <p className="max-w-[68ch] text-subhead text-pretty text-muted">{formula.when}</p>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
