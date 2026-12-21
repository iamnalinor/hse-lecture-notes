import {
  formatWeight,
  modulesLabel,
  type PudElement,
  type PudPage,
  type PudStage,
  stageFormulas,
} from "#web/domain/pud.ts";

import {
  blockingLabel,
  ContentSection,
  credits,
  FormulaTex,
  NoteList,
  RulesSection,
  TeacherLinks,
} from "./parts.tsx";

const H2 = "mt-14 mb-5 scroll-mt-6 text-title2 font-bold tracking-tight text-ink";
const SWATCHES = ["bg-def", "bg-thm", "bg-ex", "bg-org", "bg-prob", "bg-red"] as const;
const swatch = (at: number): string => SWATCHES[at % SWATCHES.length] ?? "bg-muted";

const Facts = ({ page }: { readonly page: PudPage }) => {
  const facts = [
    ["Модули", modulesLabel(page.modules).replace(/^Модули? /u, "")],
    ["Кредиты", page.credits > 0 ? String(page.credits) : "—"],
    ["Статус", page.status],
    ["Преподаватели", String(page.teachers.length)],
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {facts.map(([term, value]) => (
        <div className="rounded-2xl bg-wash px-4 py-3.5" key={term}>
          <dt className="text-footnote text-muted">{term}</dt>
          <dd className="mt-1 text-title3 font-bold tracking-tight text-ink first-letter:uppercase">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
};

const WeightBar = ({ elements }: { readonly elements: readonly PudElement[] }) => (
  <div aria-hidden="true" className="flex h-3 gap-0.5 overflow-hidden rounded-full">
    {elements.map((element, at) => (
      <span
        className={swatch(at)}
        key={element.name}
        style={{ flexGrow: element.weight }}
        title={`${element.name}: ${formatWeight(element.weight)}`}
      />
    ))}
  </div>
);

const Legend = ({ elements }: { readonly elements: readonly PudElement[] }) => (
  <ul className="mt-4 divide-y divide-rule/70">
    {elements.map((element, at) => (
      <li className="flex items-baseline gap-3 py-2.5" key={element.name}>
        <span className={`size-2.5 shrink-0 -translate-y-px rounded-full ${swatch(at)}`} />
        <span className="min-w-0 flex-1">
          <span className="text-body text-ink">{element.name}</span>
          <span className="block text-footnote text-muted">
            {[
              element.when,
              blockingLabel(element),
              element.parts.map((part) => part.name).join(", "),
            ]
              .filter((part) => part !== undefined && part !== "")
              .join(" · ")}
          </span>
        </span>
        <span className="text-body font-semibold text-ink tabular-nums">
          {formatWeight(element.weight)}
        </span>
      </li>
    ))}
  </ul>
);

const Formulas = ({ stage }: { readonly stage: PudStage }) => (
  <div className="mt-5 grid min-w-0 gap-3">
    {stageFormulas(stage).map((formula) => (
      <div className="min-w-0 rounded-xl border border-rule px-4 py-3" key={formula.label}>
        <p className="text-footnote font-semibold tracking-wide text-muted uppercase">
          {formula.label}
        </p>
        <FormulaTex formula={formula} />
        {formula.when !== undefined && (
          <p className="text-subhead text-pretty text-muted">{formula.when}</p>
        )}
      </div>
    ))}
  </div>
);

const StageCard = ({ stage }: { readonly stage: PudStage }) => (
  <article className="min-w-0 rounded-3xl border border-rule bg-card p-5 sm:p-6">
    <h3 className="mb-4 text-title3 font-bold tracking-tight text-ink">
      {modulesLabel(stage.modules)}
    </h3>
    <WeightBar elements={stage.elements} />
    <Legend elements={stage.elements} />
    <Formulas stage={stage} />
    <NoteList notes={stage.notes} />
  </article>
);

/** Variant A: facts as tiles, every stage as a card with a bar of weights and its formulas. */
export const SummaryBody = ({ page }: { readonly page: PudPage }) => (
  <>
    <Facts page={page} />
    {page.summary !== undefined && (
      <p className="mt-8 max-w-[68ch] text-body text-pretty text-ink">{page.summary}</p>
    )}
    {page.grading.length > 0 && (
      <section aria-labelledby="grading">
        <h2 className={H2} id="grading">
          Оценка
        </h2>
        <div className="grid items-start gap-5 lg:grid-cols-2">
          {page.grading.map((stage) => (
            <StageCard key={modulesLabel(stage.modules)} stage={stage} />
          ))}
        </div>
        {page.final !== undefined && (
          <p className="mt-5 text-body text-pretty text-ink">{page.final}</p>
        )}
      </section>
    )}
    <RulesSection heading={H2} page={page} />
    <ContentSection heading={H2} page={page} />
    <section aria-labelledby="teachers">
      <h2 className={H2} id="teachers">
        Преподаватели
      </h2>
      <TeacherLinks page={page} />
      {page.volume !== undefined && (
        <p className="mt-6 text-subhead text-muted">
          {[page.volume, page.credits > 0 ? credits(page.credits) : undefined]
            .filter((part) => part !== undefined)
            .join(" · ")}
        </p>
      )}
    </section>
  </>
);
