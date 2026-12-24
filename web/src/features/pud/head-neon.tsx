import type { PudPage, PudTeacher } from "#web/domain/pud.ts";

import { credits, HeadAction, ModuleChips, TeacherGrid, TeacherPhoto } from "./parts.tsx";
import { parseVolume, type VolumePart } from "./volume.ts";

const PART_TONES: Readonly<Record<number, readonly string[]>> = {
  1: ["bg-def"],
  2: ["bg-def", "bg-faint/35"],
  3: ["bg-def", "bg-def/55", "bg-faint/35"],
};
const FOUR_PART_TONES: readonly string[] = ["bg-def", "bg-def/60", "bg-muted/45", "bg-faint/30"];

const partTone = (index: number, count: number): string => {
  const palette = PART_TONES[count] ?? FOUR_PART_TONES;
  return palette[index] ?? "bg-faint/30";
};

const courseStatus = (page: PudPage): string | undefined => {
  if (page.group === "nis") {
    return "Научно-исследовательский семинар по выбору";
  }
  return page.status === "обязательный" ? undefined : page.status;
};

const splitName = (
  name: string,
): { readonly given: string | undefined; readonly surname: string } => {
  const space = name.indexOf(" ");
  return space === -1
    ? { given: undefined, surname: name }
    : { given: name.slice(space + 1), surname: name.slice(0, space) };
};

const positiveHours = (parts: readonly VolumePart[]): number =>
  parts.reduce(
    (sum, part) => sum + (Number.isFinite(part.hours) && part.hours > 0 ? part.hours : 0),
    0,
  );

const VolumeParts = ({ parts }: { readonly parts: readonly VolumePart[] }) => {
  if (parts.length === 0) {
    return null;
  }
  const hasBar = positiveHours(parts) > 0;
  return (
    <>
      {hasBar && (
        <div
          aria-hidden="true"
          className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-md bg-wash"
        >
          {parts.map((part, at) => (
            <span
              className={`h-full min-w-1.5 basis-0 ${partTone(at, parts.length)}`}
              key={part.name}
              style={{ flexGrow: Math.max(part.hours, 0) }}
            />
          ))}
        </div>
      )}
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
        {parts.map((part, at) => (
          <li className="inline-flex items-baseline gap-1.5 text-footnote" key={part.name}>
            <span
              aria-hidden="true"
              className={`size-2 shrink-0 self-center rounded-md ${partTone(at, parts.length)}`}
            />
            <span className="font-semibold text-ink tabular-nums">
              {part.hours}
              {"\u{A0}ч"}
            </span>
            <span className="text-muted">{part.name}</span>
          </li>
        ))}
      </ul>
    </>
  );
};

const VolumeBlock = ({
  creditsCount,
  parts,
  total,
}: {
  readonly creditsCount: number;
  readonly parts: readonly VolumePart[];
  readonly total: string | undefined;
}) => (
  <div className="px-4 py-3.5 sm:px-5 sm:py-4">
    <dt className="sr-only">Объем</dt>
    <dd>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
        {creditsCount > 0 && (
          <span className="text-title2 font-bold tracking-tight text-ink tabular-nums">
            {credits(creditsCount)}
          </span>
        )}
        {total !== undefined && (
          <span
            className={
              creditsCount > 0
                ? "text-title3 font-semibold text-muted tabular-nums"
                : "text-title2 font-bold tracking-tight text-ink tabular-nums"
            }
          >
            {total}
          </span>
        )}
      </div>
      <VolumeParts parts={parts} />
    </dd>
  </div>
);

const CourseSpecs = ({ page }: { readonly page: PudPage }) => {
  const volume = parseVolume(page.volume);
  const hasVolume = page.credits > 0 || volume.total !== undefined;
  const facts = [
    page.language === undefined ? undefined : { term: "Язык", value: page.language },
    page.format === undefined ? undefined : { term: "Формат", value: page.format },
  ].filter((fact) => fact !== undefined);

  if (!hasVolume && facts.length === 0) {
    return null;
  }

  return (
    <dl className="divide-y divide-rule rounded-xl border border-rule bg-card">
      {hasVolume && (
        <VolumeBlock creditsCount={page.credits} parts={volume.parts} total={volume.total} />
      )}
      {facts.map((fact) => (
        <div
          className="grid grid-cols-[5rem_minmax(0,1fr)] items-baseline gap-x-3 px-4 py-3 sm:px-5"
          key={fact.term}
        >
          <dt className="text-footnote text-muted">{fact.term}</dt>
          <dd className="text-subhead text-pretty text-ink">{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
};

const TeacherItem = ({ teacher }: { readonly teacher: PudTeacher }) => {
  const { given, surname } = splitName(teacher.name);
  const content = (
    <>
      {/* 44px stays within the 90px minimum source photo size at 2x density; ring separates white studio portraits from paper. */}
      <TeacherPhoto className="size-11 text-footnote ring-1 ring-rule" teacher={teacher} />
      <span className="min-w-0">
        <span
          className={`block text-subhead font-semibold text-ink ${
            teacher.url === undefined ? "" : "transition-colors group-hover/teacher:text-def"
          }`}
        >
          {surname}
          {given !== undefined && " "}
        </span>
        {given !== undefined && <span className="block text-footnote text-muted">{given}</span>}
      </span>
    </>
  );

  if (teacher.url === undefined) {
    return <div className="-mx-1.5 flex items-center gap-2.5 px-1.5 py-1">{content}</div>;
  }

  return (
    <a
      className="group/teacher -mx-1.5 flex items-center gap-2.5 rounded-lg px-1.5 py-1 no-underline hover:bg-wash"
      href={teacher.url}
      rel="noreferrer"
      target="_blank"
    >
      {content}
    </a>
  );
};

const TeachersRoster = ({ teachers }: { readonly teachers: readonly PudTeacher[] }) => {
  if (teachers.length === 0) {
    return null;
  }

  return (
    <section aria-labelledby="pud-teachers" className="mt-5 border-t border-rule pt-4">
      {/* The 13rem label column aligns with the specification and grading grids below the header. */}
      <div className="grid gap-x-6 gap-y-2.5 lg:grid-cols-[13rem_minmax(0,1fr)] lg:items-start">
        <p className="flex items-baseline gap-2 lg:pt-1.5" id="pud-teachers">
          <span className="text-subhead font-semibold text-ink">
            {teachers.length === 1 ? "Преподаватель" : "Преподаватели"}
          </span>
          {teachers.length > 1 && (
            <span className="text-footnote text-faint tabular-nums">{teachers.length}</span>
          )}
        </p>
        <TeacherGrid
          className="grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
          Item={TeacherItem}
          teachers={teachers}
        />
      </div>
    </section>
  );
};

export const NeonHead = ({ page }: { readonly page: PudPage }) => {
  const status = courseStatus(page);
  const hasSpecs =
    page.credits > 0 ||
    page.volume !== undefined ||
    page.language !== undefined ||
    page.format !== undefined;

  return (
    <div className="border-b border-rule pt-3 pb-5 sm:pt-4 sm:pb-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          <ModuleChips modules={page.modules} />
          {status !== undefined && (
            <span className="text-subhead text-pretty text-muted">{status}</span>
          )}
        </div>
        <HeadAction page={page} />
      </div>

      <div
        className={
          hasSpecs
            ? "mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(21rem,27rem)] lg:items-start lg:gap-10"
            : "mt-4"
        }
      >
        <div className="min-w-0">
          <h1 className="text-title2 font-bold tracking-tight text-balance text-ink sm:text-title1 xl:text-large">
            {page.title}
          </h1>
          {page.summary !== undefined && (
            <p className="mt-3 max-w-[64ch] text-body text-pretty text-ink">{page.summary}</p>
          )}
        </div>
        {hasSpecs && <CourseSpecs page={page} />}
      </div>

      <TeachersRoster teachers={page.teachers} />
    </div>
  );
};
