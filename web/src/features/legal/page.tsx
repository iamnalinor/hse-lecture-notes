import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";

import { pudIndexQuery, useCatalog } from "#web/api/queries.ts";
import { LEGAL_CRUMB, LEGAL_TITLE } from "#web/domain/legal.ts";
import { paths } from "#web/domain/paths.ts";
import {
  groupPudIndex,
  modulesLabel,
  PUD_SECTION_ID,
  PUD_TITLE,
  type PudIndexEntry,
  type PudRow,
} from "#web/domain/pud.ts";
import { useScrollToHash } from "#web/shared/reader/use-scroll-to-hash.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";
import { LegalDocList } from "#web/shared/ui/legal-list.tsx";

const H2 = "mb-2 scroll-mt-6 text-title2 font-bold tracking-tight text-ink";
const H3 = "mt-8 mb-3 text-title3 font-bold tracking-tight text-ink";
const ROW =
  "group flex min-h-11 flex-col gap-1 py-3.5 text-ink no-underline transition-colors hover:bg-wash/60 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6 sm:px-2";

/** «Научно-исследовательский семинар "Введение в веб-разработку"» → «Введение в веб-разработку». */
const seminarName = (title: string): string =>
  title
    .replace(/^(?:НИС|Научно-исследовательский семинар)\s*/u, "")
    .replace(/^[«"](.*)[»"]$/u, "$1");

const CourseLink = ({ entry }: { readonly entry: PudIndexEntry }) => (
  <Link className={ROW} to={paths.pud(entry.id)}>
    <span className="text-body font-semibold text-ink group-hover:text-def">{entry.title}</span>
    <span className="shrink-0 text-footnote whitespace-nowrap text-muted">
      {modulesLabel(entry.modules)}
    </span>
  </Link>
);

const Row = ({ row }: { readonly row: PudRow }) => {
  if (row.kind === "course") {
    return (
      <li>
        <CourseLink entry={row.entry} />
      </li>
    );
  }
  return (
    <li>
      <details className="group/nis">
        <summary className="flex min-h-11 cursor-pointer list-none flex-col gap-1 py-3.5 hover:bg-wash/60 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6 sm:px-2">
          <span className="text-body font-semibold text-ink">
            Научно-исследовательский семинар
            <span className="ml-2 font-normal text-muted">
              {String(row.entries.length)} по выбору
            </span>
          </span>
          <span className="shrink-0 text-footnote whitespace-nowrap text-muted">
            <span className="group-open/nis:hidden">Показать</span>
            <span className="hidden group-open/nis:inline">Скрыть</span>
          </span>
        </summary>
        <ul className="mb-2 border-t border-rule/60 pl-4 sm:pl-6">
          {row.entries.map((entry) => (
            <li className="border-b border-rule/60 last:border-b-0" key={entry.id}>
              <CourseLink entry={{ ...entry, title: seminarName(entry.title) }} />
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
};

const PudList = ({ index }: { readonly index: readonly PudIndexEntry[] }) => (
  <section aria-labelledby={PUD_SECTION_ID}>
    <h2 className={H2} id={PUD_SECTION_ID}>
      {PUD_TITLE}
    </h2>
    {groupPudIndex(index).map((group) => (
      <div key={group.title}>
        <h3 className={H3}>{group.title}</h3>
        <ul className="divide-y divide-rule border-y border-rule">
          {group.rows.map((row) => (
            <Row key={row.kind === "course" ? row.entry.id : "nis"} row={row} />
          ))}
        </ul>
      </div>
    ))}
  </section>
);

export const Component = () => {
  const { legal } = useCatalog();
  const index = useQuery(pudIndexQuery).data;
  useDocumentTitle(LEGAL_CRUMB);
  useScrollToHash();

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 sm:px-8 sm:pb-10 lg:pt-12">
      <header>
        <h1 className="text-large leading-[1.12] font-bold tracking-tight sm:text-display">
          {LEGAL_CRUMB}
        </h1>
      </header>

      <div className="mt-8 space-y-14">
        {index !== undefined && index.length > 0 && <PudList index={index} />}
        <section aria-labelledby="legal">
          <h2 className={H2} id="legal">
            {LEGAL_TITLE}
          </h2>
          {legal.groups.map((group) => {
            const docs = legal.documents.filter((doc) => doc.group === group.id);
            if (docs.length === 0) {
              return null;
            }
            return (
              <div key={group.id}>
                <h3 className={H3}>{group.title}</h3>
                <LegalDocList docs={docs} />
              </div>
            );
          })}
        </section>
      </div>
    </div>
  );
};
