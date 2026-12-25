import { useSuspenseQuery } from "@tanstack/react-query";
import { useLocation } from "react-router";

import { curriculumQuery, pudIndexQuery } from "#web/api/queries.ts";
import { paths } from "#web/domain/paths.ts";
import { PUD_TITLE, type PudBlock, pudBlocks, type PudIndexEntry } from "#web/domain/pud.ts";
import { plural } from "#web/domain/text.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";
import { ChevronIcon } from "#web/shared/ui/icons.tsx";
import { PudLink } from "#web/shared/ui/pud-link.tsx";

import { credits, ModuleChips } from "./parts.tsx";

const BOX = "border-y border-ink/80";
const ROW = "flex min-h-16 items-center gap-4 py-3 sm:px-2";
const metaOf = (entry: PudIndexEntry): string =>
  [
    entry.credits > 0 ? credits(entry.credits) : "без кредитов",
    entry.hours === undefined
      ? undefined
      : `${String(entry.hours)} ${plural(entry.hours, ["час", "часа", "часов"])}`,
  ]
    .filter((part) => part !== undefined)
    .join(" · ");

const CourseRow = ({ entry }: { readonly entry: PudIndexEntry }) => (
  <PudLink
    className={`${ROW} group text-ink no-underline transition-colors hover:bg-wash/60`}
    to={paths.pud(entry.id)}
  >
    <span className="min-w-0 flex-1">
      <span className="block text-body font-semibold text-pretty group-hover:text-def">
        {entry.title}
      </span>
      <span className="block text-footnote text-muted">{metaOf(entry)}</span>
    </span>
    <ModuleChips modules={entry.modules} />
  </PudLink>
);

const SeminarsRow = ({ seminars }: { readonly seminars: readonly PudIndexEntry[] }) => {
  const { hash } = useLocation();
  return (
    <details className="group/disclosure" open={hash === "#nis"}>
      <summary
        className={`${ROW} cursor-pointer list-none transition-colors select-none hover:bg-wash/60 [&::-webkit-details-marker]:hidden`}
      >
        <span className="min-w-0 flex-1">
          <span className="block text-body font-semibold text-ink">
            Научно-исследовательский семинар
          </span>
          <span className="block text-footnote text-muted">1 из {String(seminars.length)}</span>
        </span>
        <span className="shrink-0 rotate-90 text-muted transition-transform duration-200 ease-out group-open/disclosure:-rotate-90 group-hover/disclosure:text-ink">
          <ChevronIcon size={18} />
        </span>
      </summary>
      <ul className="divide-y divide-rule/70 border-t border-rule/70 pl-5 sm:pl-8">
        {seminars.map((entry) => (
          <li key={entry.id}>
            <CourseRow entry={entry} />
          </li>
        ))}
      </ul>
    </details>
  );
};

const Block = ({ block }: { readonly block: PudBlock }) => (
  <section aria-labelledby={`block-${block.id}`}>
    <h2 className="mb-3 text-title3 font-bold tracking-tight text-ink" id={`block-${block.id}`}>
      {block.title}
    </h2>
    <ul className={`${BOX} divide-y divide-rule`}>
      {block.rows.map((row) =>
        row.kind === "course" ? (
          <li key={row.entry.id}>
            <CourseRow entry={row.entry} />
          </li>
        ) : (
          <li id="nis" key="nis">
            <SeminarsRow seminars={row.entries} />
          </li>
        ),
      )}
    </ul>
  </section>
);

export const Component = () => {
  // Here the list is the page: unlike on the home page, a failed load is an error to show.
  const { data: index } = useSuspenseQuery(pudIndexQuery);
  const { data: curriculum } = useSuspenseQuery(curriculumQuery);
  useDocumentTitle(PUD_TITLE);

  return (
    <div className="mx-auto max-w-page px-4 py-6 sm:px-8 sm:pb-10 lg:pt-12">
      <h1 className="mb-10 text-large leading-[1.12] font-bold tracking-tight sm:text-display">
        {PUD_TITLE}
      </h1>
      <div className="space-y-10">
        {pudBlocks(index, curriculum).map((block) => (
          <Block block={block} key={block.id} />
        ))}
      </div>
    </div>
  );
};
