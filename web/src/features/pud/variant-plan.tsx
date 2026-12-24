import type { ReactNode } from "react";

import { useQuery } from "@tanstack/react-query";

import { curriculumQuery } from "#web/api/queries.ts";
import {
  formatWeight,
  modulesLabel,
  pudCategory,
  type PudPage,
  type PudStage,
  stageFormulas,
  stageKey,
  totalWeight,
} from "#web/domain/pud.ts";
import { TexMath } from "#web/shared/reader/tex-math.tsx";
import { categoryColor } from "#web/shared/ui/category-color.ts";

import { credits, TeacherLinks } from "./parts.tsx";
import { Weights } from "./weights.tsx";

const H2 = "mb-5 text-title2 font-bold tracking-tight text-ink";
const SECTION = "mt-14 scroll-mt-6";
/** A label on the left, its text on the right: the one grid of the page. */
const PAIR = "grid gap-x-6 gap-y-1.5 sm:grid-cols-[13rem_minmax(0,1fr)]";

const Fact = ({ children, term }: { readonly children: ReactNode; readonly term: string }) => (
  <div className={`${PAIR} py-3.5`}>
    <dt className="text-body text-muted">{term}</dt>
    <dd className="text-body text-ink">{children}</dd>
  </div>
);

/** «304 часа: 72 — лекции, 72 — семинары»: the total next to the credits, what it is made of under it. */
const Volume = ({ page }: { readonly page: PudPage }) => {
  const [hours = "", split] = page.volume?.split(": ", 2) ?? [];
  const total = [page.credits > 0 ? credits(page.credits) : "", hours].filter(
    (part) => part !== "",
  );
  return (
    total.length > 0 && (
      <Fact term="Объем">
        {total.join(", ")}
        {split !== undefined && <span className="block text-subhead text-muted">{split}</span>}
      </Fact>
    )
  );
};

const About = ({ page }: { readonly page: PudPage }) => (
  <section aria-label="О курсе" className="pt-7" id="about">
    {page.summary !== undefined && (
      <p className="mb-6 max-w-[68ch] text-body text-pretty text-ink">{page.summary}</p>
    )}
    <dl className="divide-y divide-rule border-y border-rule">
      <Volume page={page} />
      {page.language !== undefined && <Fact term="Язык">{page.language}</Fact>}
      {page.format !== undefined && <Fact term="Формат">{page.format}</Fact>}
      {page.teachers.length > 0 && (
        <Fact term={page.teachers.length === 1 ? "Преподаватель" : "Преподаватели"}>
          <TeacherLinks page={page} />
        </Fact>
      )}
    </dl>
  </section>
);

/** The formulas wrap at their plus signs, so a long sum stays readable on a phone. */
const StageFormulas = ({ stage }: { readonly stage: PudStage }) => (
  <dl className="divide-y divide-rule border-t border-rule">
    {stageFormulas(stage).map((formula) => (
      <div className={`${PAIR} p-4 sm:px-5`} key={formula.label}>
        <dt className="text-body font-semibold text-ink">{formula.label}</dt>
        <dd className="min-w-0">
          <span className="block text-subhead/8 text-ink sm:text-body/8 [&_.math-inline]:inline-block [&_.math-inline]:max-w-full">
            <TexMath display={false} tex={formula.tex} />
          </span>
          {formula.when !== undefined && (
            <p className="mt-1 text-subhead text-pretty text-muted">{formula.when}</p>
          )}
        </dd>
      </div>
    ))}
  </dl>
);

const Stage = ({ category, stage }: { readonly category: string; readonly stage: PudStage }) => {
  const total = totalWeight(stage);
  const notes =
    total > 1.001 ? [`Веса в сумме дают ${formatWeight(total)}.`, ...stage.notes] : stage.notes;
  return (
    <section
      aria-label={modulesLabel(stage.modules)}
      className="overflow-hidden rounded-xl border border-rule bg-card"
    >
      <h3 className="flex items-center gap-2.5 border-b border-rule bg-paper px-4 py-3 text-subhead font-semibold text-ink sm:px-5">
        <span
          aria-hidden="true"
          className="size-2.5 rounded-xs"
          style={{ background: categoryColor(category) }}
        />
        {modulesLabel(stage.modules)}
      </h3>
      <Weights category={category} stage={stage} />
      <StageFormulas stage={stage} />
      {notes.length > 0 && (
        <ul className="space-y-1 border-t border-rule p-4 text-subhead text-pretty text-muted sm:px-5">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </section>
  );
};

const Grading = ({ page }: { readonly page: PudPage }) => {
  const category = pudCategory(page, useQuery(curriculumQuery).data);
  if (page.grading.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby="grading" className={SECTION}>
      <h2 className={H2} id="grading">
        Оценка
      </h2>
      <div className="space-y-6">
        {page.grading.map((stage) => (
          <Stage category={category} key={stageKey(stage)} stage={stage} />
        ))}
      </div>
      {page.final !== undefined && page.grading.length > 1 && (
        <p className="mt-5 max-w-[68ch] text-body text-pretty text-ink">{page.final}</p>
      )}
    </section>
  );
};

const Rules = ({ page }: { readonly page: PudPage }) =>
  page.rules.length > 0 && (
    <section aria-labelledby="rules" className={SECTION}>
      <h2 className={H2} id="rules">
        Как сдавать
      </h2>
      <div className="divide-y divide-rule border-y border-rule">
        {page.rules.map((rule) => (
          <div className={`${PAIR} py-5`} key={rule.title}>
            <h3 className="text-body font-semibold text-pretty text-ink">{rule.title}</h3>
            <ul className="space-y-2.5 text-body text-pretty text-ink">
              {rule.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );

const Content = ({ page }: { readonly page: PudPage }) => {
  if (page.sections.length === 0) {
    return null;
  }
  const hasTopics = page.sections.some((section) => section.topics !== undefined);
  return (
    <section aria-labelledby="content" className={SECTION}>
      <h2 className={H2} id="content">
        Содержание
      </h2>
      {hasTopics ? (
        <ol className="divide-y divide-rule border-y border-rule">
          {page.sections.map((section) => (
            <li className={`${PAIR} py-3.5`} key={section.title}>
              <span className="text-body font-semibold text-pretty text-ink">{section.title}</span>
              {section.topics !== undefined && (
                <span className="text-body text-pretty text-muted">{section.topics}</span>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <ol className="list-decimal gap-x-10 pl-7 text-subhead text-pretty text-ink marker:text-muted marker:tabular-nums sm:columns-2">
          {page.sections.map((section) => (
            <li className="mb-2.5 break-inside-avoid pl-1" key={section.title}>
              {section.title}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};

/** The page under a title block that already tells about the course. */
export const PlanSections = ({ page }: { readonly page: PudPage }) => (
  <>
    <Grading page={page} />
    <Rules page={page} />
    <Content page={page} />
  </>
);

/** The syllabus in the language of the study plan: the weights as bars of the course's colour, the formulas under them. */
export const PlanBody = ({ page }: { readonly page: PudPage }) => (
  <>
    <About page={page} />
    <PlanSections page={page} />
  </>
);
