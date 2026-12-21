import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";

import { curriculumQuery, pudIndexQuery } from "#web/api/queries.ts";
import { MODULES } from "#web/domain/curriculum.ts";
import { paths } from "#web/domain/paths.ts";
import {
  type ModuleSpan,
  PUD_TITLE,
  type PudBlock,
  pudBlocks,
  type PudIndexEntry,
} from "#web/domain/pud.ts";
import { plural } from "#web/domain/text.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";
import { PlusMinusIcon } from "#web/shared/ui/icons.tsx";

import { credits } from "./parts.tsx";

const BOX = "border-y border-ink/80";
const ROW = "flex min-h-16 items-center gap-4 py-3 sm:px-2";

/** Chips of the four modules, ejudge-style: the course's modules in blue with their number, the rest grey. */
const ModuleChips = ({ modules }: { readonly modules: ModuleSpan }) => (
  <span
    aria-label={`Модули ${String(modules[0])}–${String(modules[1])}`}
    className="flex shrink-0 gap-[3px]"
    role="img"
  >
    {MODULES.map((module) => {
      const isOn = module >= modules[0] && module <= modules[1];
      return (
        <span
          className={`inline-flex h-6 min-w-7 items-center justify-center rounded-[5px] text-footnote font-semibold tabular-nums sm:min-w-8 ${isOn ? "bg-def-chip text-def-deep" : "bg-wash text-faint"}`}
          key={module}
        >
          {String(module)}
        </span>
      );
    })}
  </span>
);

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
  <Link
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
  </Link>
);

const SeminarsRow = ({ seminars }: { readonly seminars: readonly PudIndexEntry[] }) => {
  const [first] = seminars;
  if (first === undefined) {
    return null;
  }
  return (
    <details className="group/disclosure">
      <summary
        className={`${ROW} cursor-pointer list-none transition-colors select-none hover:bg-wash/60 [&::-webkit-details-marker]:hidden`}
      >
        <span className="min-w-0 flex-1">
          <span className="block text-body font-semibold text-ink">
            Научно-исследовательский семинар
          </span>
          <span className="block text-footnote text-muted">
            один из {String(seminars.length)} · {metaOf(first)}
          </span>
        </span>
        <ModuleChips modules={first.modules} />
        <span className="grid size-7 shrink-0 place-items-center rounded-full border border-rule text-muted group-hover/disclosure:border-def group-hover/disclosure:text-def">
          <PlusMinusIcon size={14} />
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
      {block.courses.map((entry) => (
        <li key={entry.id}>
          <CourseRow entry={entry} />
        </li>
      ))}
      {block.seminars.length > 0 && (
        <li>
          <SeminarsRow seminars={block.seminars} />
        </li>
      )}
    </ul>
  </section>
);

export const Component = () => {
  const index = useQuery(pudIndexQuery).data ?? [];
  const curriculum = useQuery(curriculumQuery).data;
  useDocumentTitle(PUD_TITLE);

  return (
    <div className="mx-auto max-w-[860px] px-4 py-6 sm:px-8 sm:pb-10 lg:pt-12">
      <h1 className="mb-10 text-large leading-[1.12] font-bold tracking-tight sm:text-display">
        {PUD_TITLE}
      </h1>
      {curriculum !== undefined && (
        <div className="space-y-10">
          {pudBlocks(index, curriculum).map((block) => (
            <Block block={block} key={block.id} />
          ))}
        </div>
      )}
    </div>
  );
};
