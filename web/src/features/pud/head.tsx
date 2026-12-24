import type { PudPage } from "#web/domain/pud.ts";

import { ArrowUpRightIcon } from "#web/shared/ui/icons.tsx";

import { credits, ModuleChips } from "./parts.tsx";
import { parseVolume } from "./volume.ts";
import { Workload, type WorkloadScale } from "./workload.tsx";

const kindOf = (page: PudPage): string | undefined => {
  if (page.group === "nis") {
    return "семинар по выбору";
  }
  return page.status === "обязательный" ? undefined : page.status;
};

const Detail = ({ term, text }: { readonly term: string; readonly text: string }) => (
  <p className="text-subhead">
    <span className="mr-2 text-muted">{term}</span>
    {text}
  </p>
);

/** The title, one line of facts that reads the same however few of them there are, and what the course is about. */
export const PudHead = ({
  category,
  page,
  scale,
}: {
  readonly category: string;
  readonly page: PudPage;
  readonly scale: WorkloadScale;
}) => {
  const { parts, total } = parseVolume(page.volume);
  const kind = kindOf(page);
  return (
    <div className="border-b border-rule pb-7 wrap-anywhere text-ink">
      <h1 className="my-4 text-title1 font-bold tracking-tight text-balance sm:mt-5 sm:text-large">
        {page.title}
      </h1>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-body font-semibold">
        <ModuleChips modules={page.modules} />
        {kind !== undefined && <span>{kind}</span>}
        <a
          className="group/source inline-flex min-h-8 items-center gap-1.5 font-normal text-ink sm:ml-2"
          href={page.card}
          rel="noreferrer"
          target="_blank"
        >
          <span className="underline decoration-ink/25 underline-offset-4 transition-colors duration-200 group-hover/source:decoration-ink">
            курс на hse.ru
          </span>
          <span className="text-muted transition-colors duration-200 group-hover/source:text-ink">
            <ArrowUpRightIcon size={16} />
          </span>
        </a>
        <span className="flex gap-5 sm:ml-auto">
          {page.credits > 0 && <span>{credits(page.credits)}</span>}
          {total !== undefined && <span>{total}</span>}
        </span>
      </div>
      <div className="mt-5 grid items-start gap-x-14 gap-y-6 lg:grid-cols-[7fr_5fr]">
        <div className="space-y-2">
          {page.summary !== undefined && (
            <p className="max-w-[72ch] text-body text-pretty">{page.summary}</p>
          )}
          {page.language !== undefined && <Detail term="Язык" text={page.language} />}
          {page.format !== undefined && <Detail term="Формат" text={page.format} />}
        </div>
        {parts.length > 0 && <Workload category={category} parts={parts} scale={scale} />}
      </div>
    </div>
  );
};
