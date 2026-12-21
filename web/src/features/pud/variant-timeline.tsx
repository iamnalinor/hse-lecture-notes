import {
  formatWeight,
  isSession,
  modulesLabel,
  type ModuleSpan,
  type PudElement,
  type PudPage,
  type PudStage,
  stageFormulas,
  whenSpan,
} from "#web/domain/pud.ts";

import {
  blockingLabel,
  ContentSection,
  FormulaTex,
  NoteList,
  RulesSection,
  TeacherLinks,
} from "./parts.tsx";

const H2 = "mt-16 mb-5 scroll-mt-6 text-title2 font-bold tracking-tight text-ink";

const columnsOf = ([first, last]: ModuleSpan): number[] =>
  Array.from({ length: last - first + 1 }, (_, at) => first + at);

const ModuleHeader = ({ columns }: { readonly columns: readonly number[] }) => (
  <div className="contents">
    <span />
    {columns.map((module) => (
      <span
        className="border-b border-rule pb-2 text-center text-footnote font-semibold text-muted"
        key={module}
      >
        Модуль {String(module)}
      </span>
    ))}
  </div>
);

const Bar = ({
  columns,
  element,
  stage,
}: {
  readonly columns: readonly number[];
  readonly element: PudElement;
  readonly stage: PudStage;
}) => {
  const [first, last] = whenSpan(element.when, stage.modules);
  const start = columns.indexOf(first) + 2;
  const end = columns.indexOf(last) + 3;
  const isInSession = isSession(element.when);
  return (
    <div className="contents">
      <span className="col-start-1 self-center py-1.5 pr-3 text-subhead text-ink">
        {element.name}
        {element.blocking && (
          <span className="ml-1.5 text-red" title={blockingLabel(element)}>
            ●
          </span>
        )}
      </span>
      <span
        className={`my-1 flex min-h-9 items-center justify-between gap-2 rounded-lg px-3 text-subhead ${isInSession ? "justify-self-end border-2 border-dashed border-def bg-def-soft" : "bg-wash"}`}
        style={{ gridColumn: `${String(start)} / ${String(end)}` }}
        title={element.when}
      >
        <span className="truncate text-muted">
          {isInSession ? "сессия" : element.parts.map((part) => part.name).join(", ")}
        </span>
        <span className="font-semibold text-ink tabular-nums">{formatWeight(element.weight)}</span>
      </span>
    </div>
  );
};

const Compare = ({ stage }: { readonly stage: PudStage }) => {
  const formulas = stageFormulas(stage);
  return (
    <div className="mt-6 grid gap-3">
      {formulas.map((formula, at) => (
        <div
          className="flex min-w-0 flex-col rounded-2xl border border-rule p-4"
          key={formula.label}
        >
          <p className="flex items-center gap-2 text-subhead font-semibold text-ink">
            {formulas.length > 1 && (
              <span className="grid size-6 place-items-center rounded-full bg-ink text-caption text-paper">
                {String(at + 1)}
              </span>
            )}
            {formula.label}
          </p>
          <FormulaTex formula={formula} />
          {formula.when !== undefined && (
            <p className="mt-auto pt-2 text-footnote text-pretty text-muted">{formula.when}</p>
          )}
        </div>
      ))}
    </div>
  );
};

const StageBlock = ({ page, stage }: { readonly page: PudPage; readonly stage: PudStage }) => {
  const columns = columnsOf(page.modules);
  return (
    <div className="mt-10 first:mt-0">
      <h3 className="mb-3 text-title3 font-bold tracking-tight text-ink">
        {modulesLabel(stage.modules)}
      </h3>
      <div className="overflow-x-auto">
        <div
          className="grid min-w-[560px] gap-x-1"
          style={{
            gridTemplateColumns: `minmax(9rem, 14rem) repeat(${String(columns.length)}, minmax(0, 1fr))`,
          }}
        >
          <ModuleHeader columns={columns} />
          {stage.elements.map((element) => (
            <Bar columns={columns} element={element} key={element.name} stage={stage} />
          ))}
        </div>
      </div>
      <Compare stage={stage} />
      <NoteList notes={stage.notes} />
    </div>
  );
};

/** Variant C: the elements on a timeline of the modules, the cases of the formula side by side. */
export const TimelineBody = ({ page }: { readonly page: PudPage }) => (
  <>
    {page.summary !== undefined && (
      <p className="max-w-[68ch] text-body text-pretty text-ink">{page.summary}</p>
    )}
    {page.grading.length > 0 && (
      <section aria-labelledby="grading">
        <h2 className={H2} id="grading">
          Оценка
        </h2>
        <p className="-mt-2 mb-6 text-footnote text-muted">
          <span className="text-red">●</span> блокирующий элемент · пунктир — сдается в сессию
        </p>
        {page.grading.map((stage) => (
          <StageBlock key={modulesLabel(stage.modules)} page={page} stage={stage} />
        ))}
        {page.final !== undefined && <p className="mt-8 text-body text-ink">{page.final}</p>}
      </section>
    )}
    <div className="grid gap-x-12 lg:grid-cols-2">
      <RulesSection heading={H2} page={page} />
      <ContentSection heading={H2} page={page} />
    </div>
    <section aria-labelledby="teachers">
      <h2 className={H2} id="teachers">
        Преподаватели
      </h2>
      <TeacherLinks page={page} />
      {page.volume !== undefined && <p className="mt-6 text-subhead text-muted">{page.volume}</p>}
    </section>
  </>
);
