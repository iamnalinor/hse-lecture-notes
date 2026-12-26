import { useSuspenseQuery } from "@tanstack/react-query";

import { curriculumQuery, pudIndexQuery } from "#web/api/queries.ts";
import { paths } from "#web/domain/paths.ts";
import { PUD_TITLE, type PudBlock, pudBlocks, type PudIndexEntry } from "#web/domain/pud.ts";
import { plural } from "#web/domain/text.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";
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

const Block = ({ block }: { readonly block: PudBlock }) => (
  <section aria-labelledby={`block-${block.id}`} id={block.id}>
    <h2 className="mb-3 text-title3 font-bold tracking-tight text-ink" id={`block-${block.id}`}>
      {block.title}
    </h2>
    <ul className={`${BOX} divide-y divide-rule`}>
      {block.entries.map((entry) => (
        <li key={entry.id}>
          <CourseRow entry={entry} />
        </li>
      ))}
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
