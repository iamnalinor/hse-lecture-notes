import { Link } from "react-router";

import type { CourseInfo } from "#web/domain/courses.ts";
import type { DocMeta, LectureEntry } from "#web/domain/schemas.ts";

import { NO_DOCUMENT_BACK } from "#web/domain/navigation.ts";
import { paths } from "#web/domain/paths.ts";
import { syncedLabel } from "#web/domain/synced.ts";
import { DocumentByline } from "#web/shared/ui/document-byline.tsx";
import { CheckIcon, ChevronIcon, ChevronLeftIcon } from "#web/shared/ui/icons.tsx";
import { PdfLink } from "#web/shared/ui/pdf-link.tsx";

type Props = {
  readonly entry: LectureEntry;
  readonly info: CourseInfo;
  readonly meta: DocMeta;
  readonly next: LectureEntry | undefined;
  readonly prev: LectureEntry | undefined;
};

/**
The lecture number is said once, in the switcher row: back and course / lecture on the left,
steps to the neighbours on the right. The title follows, then the date and the PDF.
The reading time is said in the table of contents.
*/
export const LectureHeader = ({ entry, info, meta, next, prev }: Props) => (
  <header>
    <nav
      aria-label="Лекции курса"
      className="flex items-center gap-3 pt-6 text-subhead text-muted lg:pt-12"
    >
      <DocumentByline
        current={`Лекция ${meta.lecture}`}
        parentName={info.name}
        parentShort={info.short}
        parentTo={paths.course(info.id)}
      />
      <span className="flex shrink-0 overflow-hidden rounded-lg border border-rule bg-card">
        <Step course={info.id} dir="prev" lecture={prev} />
        <span aria-hidden="true" className="w-px bg-rule" />
        <Step course={info.id} dir="next" lecture={next} />
      </span>
    </nav>
    <h1 className="my-4 text-headline font-bold tracking-tight text-balance sm:mt-5 sm:text-title1">
      {meta.title}
    </h1>
    <div className="flex items-center gap-4 text-footnote text-muted">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
        <span>{meta.dateRu}</span>
        <SyncedLine entry={entry} />
      </div>
      <span className="shrink-0">
        <PdfLink course={info.id} docId={entry.weekId} variant="button" />
      </span>
    </div>
  </header>
);

const SyncedLine = ({ entry }: { readonly entry: LectureEntry }) => {
  const label = syncedLabel(entry.synced);
  return label === null ? null : (
    <span className="inline-flex items-center gap-1">
      <span className="text-ex">
        <CheckIcon size={14} />
      </span>
      {label}
    </span>
  );
};

const STEP =
  "flex h-11 min-w-12 items-center justify-center gap-1 px-2.5 text-subhead font-semibold tabular-nums no-underline";

/** One half of the switcher: an arrow and the neighbour's number, or a dimmed arrow at the ends. */
function Step({
  course,
  dir,
  lecture,
}: {
  readonly course: string;
  readonly dir: "next" | "prev";
  readonly lecture: LectureEntry | undefined;
}) {
  const arrow = dir === "prev" ? <ChevronLeftIcon size={16} /> : <ChevronIcon size={16} />;
  if (lecture === undefined) {
    return (
      <span aria-hidden="true" className={`${STEP} text-rule`}>
        {arrow}
      </span>
    );
  }
  const label = `${dir === "prev" ? "Предыдущая" : "Следующая"}: лекция ${String(lecture.lecture)}, ${lecture.title}`;
  return (
    <Link
      aria-keyshortcuts={dir === "prev" ? "ArrowLeft" : "ArrowRight"}
      aria-label={label}
      className={`${STEP} text-ink hover:bg-wash`}
      state={NO_DOCUMENT_BACK}
      title={label}
      to={paths.lecture(course, lecture.weekId)}
    >
      {dir === "prev" && arrow}
      {lecture.lecture}
      {dir === "next" && arrow}
    </Link>
  );
}
