import { useState } from "react";

import type { TocItem } from "#web/domain/schemas.ts";

import {
  formatWeight,
  modulesLabel,
  type PudElement,
  type PudPage,
  type PudStage,
  stageFormulas,
} from "#web/domain/pud.ts";
import { DocToc } from "#web/shared/ui/toc/document.tsx";
import { TocSheet } from "#web/shared/ui/toc/sheet.tsx";

import {
  ContentSection,
  credits,
  detailsOf,
  FormulaTex,
  NoteList,
  RulesSection,
  TeacherLinks,
} from "./parts.tsx";

const H2 = "mt-16 mb-5 scroll-mt-6 text-title2 font-bold tracking-tight text-ink";
const H3 = "mt-10 mb-4 text-footnote font-semibold tracking-wide text-muted uppercase";

const tocOf = (page: PudPage): TocItem[] => [
  ...(page.grading.length > 0 ? [{ id: "grading", level: 1, text: "Оценка" }] : []),
  ...(page.rules.length > 0 ? [{ id: "rules", level: 1, text: "Как сдавать" }] : []),
  ...(page.sections.length > 0 ? [{ id: "content", level: 1, text: "Содержание" }] : []),
  { id: "about", level: 1, text: "О курсе" },
];

export const DocumentAside = ({ page }: { readonly page: PudPage }) => (
  <DocToc caption={page.title} toc={tocOf(page)} />
);

const Scenarios = ({ stage }: { readonly stage: PudStage }) => {
  const formulas = stageFormulas(stage);
  const [at, setAt] = useState(0);
  const formula = formulas[at] ?? formulas[0];
  if (formula === undefined) {
    return null;
  }
  return (
    <div className="rounded-2xl bg-wash p-4 sm:p-5">
      {formulas.length > 1 && (
        <div className="mb-3 inline-flex rounded-full bg-paper p-1" role="tablist">
          {formulas.map((item, index) => (
            <button
              aria-selected={index === at}
              className="min-h-9 rounded-full px-4 text-subhead font-semibold text-muted transition-colors hover:text-ink aria-selected:bg-ink aria-selected:text-paper"
              key={item.label}
              onClick={() => {
                setAt(index);
              }}
              role="tab"
              type="button"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
      <FormulaTex formula={formula} />
      {formula.when !== undefined && (
        <p className="mt-2 max-w-[60ch] text-subhead text-pretty text-muted">{formula.when}</p>
      )}
    </div>
  );
};

const Leader = ({
  label,
  sub,
  weight,
}: {
  readonly label: string;
  readonly sub?: string | undefined;
  readonly weight: string;
}) => (
  <div className="flex items-baseline gap-2">
    <span className="min-w-0">
      {label}
      {sub !== undefined && <span className="ml-2 text-footnote text-muted">{sub}</span>}
    </span>
    <span
      aria-hidden="true"
      className="min-w-6 flex-1 translate-y-[-3px] border-b border-dotted border-faint"
    />
    <span className="font-semibold tabular-nums">{weight}</span>
  </div>
);

const ElementLine = ({ element }: { readonly element: PudElement }) => (
  <li className="py-2">
    <Leader label={element.name} sub={detailsOf(element)} weight={formatWeight(element.weight)} />
    {element.parts.length > 0 && (
      <ul className="mt-1 space-y-1 border-l border-rule pl-4 text-subhead text-muted">
        {element.parts.map((part) => (
          <li key={part.name}>
            <Leader label={part.name} sub={detailsOf(part)} weight={formatWeight(part.weight)} />
          </li>
        ))}
      </ul>
    )}
  </li>
);

const Stage = ({ stage }: { readonly stage: PudStage }) => (
  <div>
    <h3 className={H3}>{modulesLabel(stage.modules)}</h3>
    <Scenarios stage={stage} />
    <ul className="mt-5 max-w-[60ch] text-body text-ink">
      {stage.elements.map((element) => (
        <ElementLine element={element} key={element.name} />
      ))}
    </ul>
    <NoteList notes={stage.notes} />
  </div>
);

/** Variant B: one reading column; each stage opens with its formula and switches between the cases. */
export const DocumentBody = ({ page }: { readonly page: PudPage }) => (
  <>
    {page.summary !== undefined && (
      <p className="max-w-[62ch] text-title3/relaxed font-normal text-pretty text-ink">
        {page.summary}
      </p>
    )}
    {page.grading.length > 0 && (
      <section aria-labelledby="grading">
        <h2 className={H2} id="grading">
          Оценка
        </h2>
        {page.grading.map((stage) => (
          <Stage key={modulesLabel(stage.modules)} stage={stage} />
        ))}
        {page.final !== undefined && (
          <p className="mt-8 max-w-[62ch] border-l-2 border-def pl-4 text-body text-pretty text-ink">
            {page.final}
          </p>
        )}
      </section>
    )}
    <RulesSection heading={H2} page={page} />
    <ContentSection heading={H2} page={page} />
    <section aria-labelledby="about">
      <h2 className={H2} id="about">
        О курсе
      </h2>
      <p className="mb-4 text-body text-muted">
        {[page.volume, page.credits > 0 ? credits(page.credits) : undefined, page.status]
          .filter((part) => part !== undefined)
          .join(" · ")}
      </p>
      <TeacherLinks page={page} />
    </section>
    <TocSheet caption={page.title} toc={tocOf(page)} />
  </>
);
