import { useQuery } from "@tanstack/react-query";
import { useParams, useSearchParams } from "react-router";

import type { TocItem } from "#web/domain/schemas.ts";

import { pudIndexQuery, usePudPage } from "#web/api/queries.ts";
import { notFound } from "#web/api/use-course.ts";
import { dayMonth } from "#web/domain/dates.ts";
import { LEGAL_CRUMB } from "#web/domain/legal.ts";
import { paths } from "#web/domain/paths.ts";
import {
  currentStage,
  formatWeight,
  modulesLabel,
  type PudElement,
  type PudPage,
  type PudStage,
  stageKey,
} from "#web/domain/pud.ts";
import { plural } from "#web/domain/text.ts";
import { useScrollToHash } from "#web/shared/reader/use-scroll-to-hash.ts";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "#web/shared/ui/button.ts";
import { DocPage } from "#web/shared/ui/doc-page.tsx";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";
import { ArrowUpRightIcon } from "#web/shared/ui/icons.tsx";
import { DocToc } from "#web/shared/ui/toc/document.tsx";
import { TocSheet } from "#web/shared/ui/toc/sheet.tsx";
import { useToday } from "#web/shared/ui/today.ts";

const H2 = "mt-14 mb-4 scroll-mt-6 text-title2 font-bold tracking-tight text-ink";
const H3 = "mt-8 mb-2 text-title3 font-semibold text-ink";

const tocOf = (page: PudPage): TocItem[] => [
  { id: "about", level: 1, text: "О курсе" },
  ...(page.grading.length > 0 ? [{ id: "grading", level: 1, text: "Оценка" }] : []),
  ...(page.rules.length > 0 ? [{ id: "rules", level: 1, text: "Как сдавать" }] : []),
  ...(page.sections.length > 0 ? [{ id: "content", level: 1, text: "Содержание" }] : []),
];

const credits = (n: number): string =>
  `${String(n)} ${plural(n, ["кредит", "кредита", "кредитов"])}`;

const About = ({ page }: { readonly page: PudPage }) => {
  const rows = [
    ["Объем", page.volume],
    ["Язык", page.language],
    ["Формат", page.format],
  ].filter((row): row is [string, string] => row[1] !== undefined);
  return (
    <section aria-labelledby="about">
      <h2 className={H2} id="about">
        О курсе
      </h2>
      {page.summary !== undefined && (
        <p className="max-w-[68ch] text-body text-pretty text-ink">{page.summary}</p>
      )}
      {rows.length > 0 && (
        <dl className="mt-4 divide-y divide-rule border-y border-rule">
          {rows.map(([term, value]) => (
            <div className="grid gap-1 py-3 sm:grid-cols-[30%_1fr] sm:gap-4" key={term}>
              <dt className="text-subhead text-muted sm:text-body">{term}</dt>
              <dd className="text-body text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {page.teachers.length > 0 && (
        <>
          <h3 className={H3}>{page.teachers.length === 1 ? "Преподаватель" : "Преподаватели"}</h3>
          <ul className="grid gap-x-6 gap-y-2 text-body sm:grid-cols-2">
            {page.teachers.map((teacher) => (
              <li key={teacher.name}>
                {teacher.url === undefined ? (
                  teacher.name
                ) : (
                  <a
                    className="text-ink underline decoration-rule underline-offset-3 hover:decoration-current"
                    href={teacher.url}
                    rel="noreferrer"
                    target="_blank"
                  >
                    {teacher.name}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
};

const When = ({
  item,
}: {
  readonly item: { date?: string | undefined; when?: string | undefined };
}) => (item.date === undefined ? (item.when ?? "") : dayMonth(item.date));

const Blocking = ({
  item,
}: {
  readonly item: { blocking: boolean; threshold?: number | undefined };
}) =>
  item.blocking && (
    <span className="block text-footnote text-muted">
      {item.threshold === undefined
        ? "блокирующий"
        : `блокирующий, порог ${formatWeight(item.threshold)}`}
    </span>
  );

const ElementRows = ({ element }: { readonly element: PudElement }) => {
  const isNested = element.parts.length > 0;
  return (
    <>
      <tr className={isNested ? "" : "border-b border-rule"}>
        <td className="py-3 pr-4">
          <span className="block text-ink">{element.name}</span>
          <Blocking item={element} />
        </td>
        <td className="py-3 pr-4 text-muted">
          <When item={element} />
        </td>
        <td className="py-3 text-right font-semibold whitespace-nowrap text-ink tabular-nums">
          {formatWeight(element.weight)}
        </td>
      </tr>
      {element.parts.map((part, at) => (
        <tr
          className={
            at === element.parts.length - 1
              ? "border-b border-rule"
              : "border-b border-dashed border-rule/60"
          }
          key={`${String(at)}-${part.name}`}
        >
          <td className="px-4 py-2">
            <span className="block text-ink">{part.name}</span>
            <Blocking item={part} />
          </td>
          <td className="py-2 pr-4 text-muted">
            <When item={part} />
          </td>
          <td className="py-2 text-right whitespace-nowrap text-muted tabular-nums">
            {formatWeight(part.weight)}
          </td>
        </tr>
      ))}
    </>
  );
};

const StageView = ({ stage }: { readonly stage: PudStage }) => (
  <>
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-body">
        <thead>
          <tr className="border-b border-muted text-left text-footnote font-semibold text-muted">
            <th className="py-2 pr-4 font-semibold">Элемент</th>
            <th className="py-2 pr-4 font-semibold">Когда</th>
            <th className="py-2 text-right font-semibold">Вес</th>
          </tr>
        </thead>
        <tbody>
          {stage.elements.map((element) => (
            <ElementRows element={element} key={element.name} />
          ))}
        </tbody>
      </table>
    </div>
    {stage.notes.length > 0 && (
      <ul className="mt-4 max-w-[68ch] list-disc space-y-2 pl-5 text-body text-ink">
        {stage.notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    )}
  </>
);

const Grading = ({ page }: { readonly page: PudPage }) => {
  const [search, setSearch] = useSearchParams();
  const today = useToday();
  const stages = page.grading;
  const chosen = stages.findIndex((stage) => stageKey(stage) === search.get("modules"));
  const at = chosen === -1 ? currentStage(stages, today) : chosen;
  const stage = stages[at];
  if (stage === undefined) {
    return null;
  }
  return (
    <section aria-labelledby="grading">
      <div className="mt-14 mb-4 flex flex-wrap items-center justify-between gap-4">
        <h2 className="scroll-mt-6 text-title2 font-bold tracking-tight text-ink" id="grading">
          Оценка
        </h2>
        {stages.length > 1 && (
          <div aria-label="Модули" className="flex gap-2" role="group">
            {stages.map((item, index) => (
              <button
                aria-pressed={index === at}
                className={index === at ? BUTTON_PRIMARY : BUTTON_SECONDARY}
                key={stageKey(item)}
                onClick={() => {
                  setSearch(
                    (prev) => {
                      const next = new URLSearchParams(prev);
                      next.set("modules", stageKey(item));
                      return next;
                    },
                    { preventScrollReset: true, replace: true },
                  );
                }}
                type="button"
              >
                {modulesLabel(item.modules)}
              </button>
            ))}
          </div>
        )}
      </div>
      {stages.length === 1 && (
        <p className="mb-3 text-subhead text-muted">{modulesLabel(stage.modules)}</p>
      )}
      <StageView stage={stage} />
      {page.final !== undefined && (
        <p className="mt-6 max-w-[68ch] text-body text-ink">{page.final}</p>
      )}
    </section>
  );
};

const Rules = ({ page }: { readonly page: PudPage }) => (
  <section aria-labelledby="rules">
    <h2 className={H2} id="rules">
      Как сдавать
    </h2>
    {page.rules.map((rule) => (
      <div key={rule.title}>
        <h3 className={H3}>{rule.title}</h3>
        <ul className="max-w-[68ch] list-disc space-y-2 pl-5 text-body text-pretty text-ink">
          {rule.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    ))}
  </section>
);

const Content = ({ page }: { readonly page: PudPage }) => {
  const hasTopics = page.sections.some((section) => section.topics !== undefined);
  return (
    <section aria-labelledby="content">
      <h2 className={H2} id="content">
        Содержание
      </h2>
      <ol
        className={`max-w-[68ch] list-decimal space-y-2 pl-6 text-body text-pretty text-ink marker:text-muted ${hasTopics ? "space-y-3" : ""}`}
      >
        {page.sections.map((section) => (
          <li key={section.title}>
            {hasTopics ? <span className="font-semibold">{section.title}.</span> : section.title}
            {section.topics !== undefined && ` ${section.topics}`}
          </li>
        ))}
      </ol>
    </section>
  );
};

export const Component = () => {
  const id = useParams()["pudId"] ?? "";
  const index = useQuery(pudIndexQuery).data;
  if (index?.every((entry) => entry.id !== id) === true) {
    notFound();
  }
  const page = usePudPage(id);
  useDocumentTitle(`${page.title} · План учебной дисциплины`);
  useScrollToHash();
  const toc = tocOf(page);

  return (
    <DocPage
      actions={
        <a className={BUTTON_SECONDARY} href={page.card} rel="noreferrer" target="_blank">
          <ArrowUpRightIcon size={16} />
          Карточка курса на hse.ru
        </a>
      }
      aside={<DocToc caption={page.title} toc={toc} />}
      course="pud"
      courseName={LEGAL_CRUMB}
      heading={page.title}
      meta={
        <span className="flex flex-wrap gap-x-4 gap-y-1">
          {page.group === "nis" && <span>Научно-исследовательский семинар</span>}
          <span>{modulesLabel(page.modules)}</span>
          {page.credits > 0 && <span>{credits(page.credits)}</span>}
          {page.status !== "обязательный" && <span>{page.status}</span>}
        </span>
      }
      pageName={page.title}
      parentTo={paths.pudList()}
    >
      <About page={page} />
      {page.grading.length > 0 && <Grading page={page} />}
      {page.rules.length > 0 && <Rules page={page} />}
      {page.sections.length > 0 && <Content page={page} />}
      <TocSheet caption={page.title} toc={toc} />
    </DocPage>
  );
};
