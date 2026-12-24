import type { PudPage, PudTeacher } from "#web/domain/pud.ts";

import { credits, HeadAction, ModuleChips, TeacherGrid, TeacherPhoto } from "./parts.tsx";
import { parseVolume, type VolumePart } from "./volume.ts";

const SHADES = ["bg-def", "bg-def/55", "bg-def/30", "bg-def/15"] as const;

/** Where the hours go: one bar split between lectures, seminars and work at home, with a legend. */
const HoursBar = ({ parts }: { readonly parts: readonly VolumePart[] }) => (
  <>
    <div aria-hidden="true" className="mt-4 flex h-2.5 gap-0.5 overflow-hidden rounded-full">
      {parts.map((part, at) => (
        <span className={SHADES[at]} key={part.name} style={{ flexGrow: part.hours }} />
      ))}
    </div>
    <ul className="mt-3 space-y-1 text-subhead text-muted">
      {parts.map((part, at) => (
        <li className="flex items-center gap-2" key={part.name}>
          <span aria-hidden="true" className={`size-2.5 rounded-xs ${SHADES[at] ?? ""}`} />
          <span className="first-letter:uppercase">{part.name}</span>
          <span className="ml-auto text-ink tabular-nums">{part.hours}</span>
        </li>
      ))}
    </ul>
  </>
);

const Workload = ({ page }: { readonly page: PudPage }) => {
  const { parts, total } = parseVolume(page.volume);
  if (total === undefined && page.credits === 0) {
    return null;
  }
  return (
    <section
      aria-label="Объем"
      className="rounded-xl border border-rule bg-card p-5 lg:w-88 lg:shrink-0"
    >
      <p className="flex items-baseline justify-between gap-4 text-title3 font-bold text-ink">
        {page.credits > 0 && <span>{credits(page.credits)}</span>}
        {total !== undefined && <span className="text-body font-normal text-muted">{total}</span>}
      </p>
      {parts.length > 0 && <HoursBar parts={parts} />}
    </section>
  );
};

/** «Бельдиев / Иван Сергеевич» next to the photo. */
const Teacher = ({ teacher }: { readonly teacher: PudTeacher }) => {
  const [surname = "", ...rest] = teacher.name.split(" ");
  const body = (
    <>
      <TeacherPhoto
        className="size-10 text-footnote sm:size-12 sm:text-subhead"
        teacher={teacher}
      />
      <span className="min-w-0 text-subhead/5">
        <span className="block font-semibold text-ink group-hover:text-def">{surname}</span>{" "}
        <span className="block text-muted">{rest.join(" ")}</span>
      </span>
    </>
  );
  const row = "group flex min-h-12 items-center gap-2.5 sm:gap-3";
  return teacher.url === undefined ? (
    <span className={row}>{body}</span>
  ) : (
    <a className={`${row} no-underline`} href={teacher.url} rel="noreferrer" target="_blank">
      {body}
    </a>
  );
};

/** The course on the left, its hours in a card on the right, the teachers in a row across the page. */
export const SplitHead = ({ page }: { readonly page: PudPage }) => {
  const facts = [
    page.group === "nis" ? "Научно-исследовательский семинар по выбору" : undefined,
    page.group === "nis" || page.status === "обязательный" ? undefined : page.status,
    page.language === undefined ? undefined : `Язык: ${page.language}`,
    page.format,
  ].filter((fact) => fact !== undefined);
  return (
    <div className="border-b border-rule pb-8">
      <div className="mt-4 flex flex-col gap-6 sm:mt-5 lg:flex-row lg:items-start lg:justify-between lg:gap-14">
        <div className="min-w-0">
          <h1 className="text-headline font-bold tracking-tight text-balance sm:text-title1">
            {page.title}
          </h1>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-subhead text-muted">
            <ModuleChips modules={page.modules} />
            {facts.map((fact) => (
              <span key={fact}>{fact}</span>
            ))}
          </div>
          {page.summary !== undefined && (
            <p className="mt-5 max-w-[68ch] text-body text-pretty text-ink">{page.summary}</p>
          )}
          <div className="mt-5 flex">
            <HeadAction page={page} />
          </div>
        </div>
        <Workload page={page} />
      </div>
      {page.teachers.length > 0 && (
        <section aria-label="Преподаватели" className="mt-8 border-t border-rule pt-6">
          <TeacherGrid
            className="grid-cols-2 gap-x-3 gap-y-4 sm:gap-x-6 lg:grid-cols-3 xl:grid-cols-4"
            Item={Teacher}
            teachers={page.teachers}
          />
        </section>
      )}
    </div>
  );
};
