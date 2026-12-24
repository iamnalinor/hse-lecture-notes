import type { PudPage, PudTeacher } from "#web/domain/pud.ts";

import { credits, HeadAction, ModuleChips, TeacherGrid, TeacherPhoto } from "./parts.tsx";
import { parseVolume } from "./volume.ts";

const Teacher = ({ teacher }: { readonly teacher: PudTeacher }) => {
  const [surname, ...names] = teacher.name.split(" ");
  const content = (
    <>
      <TeacherPhoto className="size-12 text-subhead" teacher={teacher} />
      <span className="min-w-0">
        <span className="block font-semibold">{surname}</span>
        <span className="text-muted">{names.join(" ")}</span>
      </span>
    </>
  );
  const row = "flex items-center gap-3 text-subhead";
  return teacher.url === undefined ? (
    <div className={row}>{content}</div>
  ) : (
    <a
      className={`${row} rounded-md text-ink transition-colors hover:text-def`}
      href={teacher.url}
      rel="noreferrer"
      target="_blank"
    >
      {content}
    </a>
  );
};

const Workload = ({ page }: { readonly page: PudPage }) => {
  const { total, parts } = parseVolume(page.volume);
  const longest = Math.max(1, ...parts.map((part) => part.hours));
  return (
    <div className="min-w-0 lg:border-l lg:border-rule lg:pl-8">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-body font-semibold">
        <ModuleChips modules={page.modules} />
        {page.credits > 0 && <span>{credits(page.credits)}</span>}
        {total !== undefined && <span>{total}</span>}
      </div>
      {parts.length > 0 && (
        <dl className="mt-3 grid gap-y-1.5 text-subhead">
          {parts.map(({ hours, name }) => (
            <div
              className="grid grid-cols-[minmax(0,12rem)_1fr_3rem] items-center gap-2"
              key={name}
            >
              <dt className="text-muted">{name}</dt>
              <dd className="col-span-2 grid grid-cols-subgrid items-center text-right font-semibold tabular-nums">
                <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-md bg-wash">
                  <span
                    className="block h-full rounded-md bg-def"
                    style={{ width: `${String((hours / longest) * 100)}%` }}
                  />
                </span>
                <span>{String(hours)} ч</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
};

export const AstraHead = ({ page }: { readonly page: PudPage }) => {
  const status = page.group === "nis" ? "Научно-исследовательский семинар по выбору" : page.status;
  return (
    <div className="mt-5 space-y-5 wrap-anywhere text-ink" id="about">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="min-w-0 flex-[1_1_22rem] text-title1 font-bold tracking-tight text-balance sm:text-large">
          {page.title}
        </h1>
        <HeadAction page={page} />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[7fr_5fr] lg:gap-8">
        <div className="space-y-2">
          {status !== "обязательный" && (
            <p className="text-subhead font-semibold text-def">{status}</p>
          )}
          {page.summary !== undefined && (
            <p className="max-w-[72ch] text-body text-pretty">{page.summary}</p>
          )}
          {page.language !== undefined && (
            <p className="text-subhead">
              <span className="mr-2 text-muted">Язык</span>
              {page.language}
            </p>
          )}
          {page.format !== undefined && (
            <p className="text-subhead">
              <span className="mr-2 text-muted">Формат</span>
              {page.format}
            </p>
          )}
        </div>
        <Workload page={page} />
      </div>
      {page.teachers.length > 0 && (
        <section className="border-t border-rule pt-4">
          <h2 className="mb-3 text-body font-semibold">
            {page.teachers.length === 1 ? "Преподаватель" : "Преподаватели"}
          </h2>
          <TeacherGrid
            className="gap-x-5 gap-y-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
            Item={Teacher}
            teachers={page.teachers}
          />
        </section>
      )}
    </div>
  );
};
