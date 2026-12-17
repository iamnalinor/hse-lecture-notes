import { Navigate, useLocation, useParams } from "react-router";

import type { CourseInfo } from "#web/domain/courses.ts";
import type { LectureEntry } from "#web/domain/schemas.ts";

import { useDocMeta, useFragment } from "#web/api/queries.ts";
import { notFound, useCourse } from "#web/api/use-course.ts";
import { neighbours, resolveLecture } from "#web/domain/lectures.ts";
import { paths } from "#web/domain/paths.ts";
import { NoteLayout } from "#web/shared/reader/note-layout.tsx";
import { useScrollToHash } from "#web/shared/reader/use-scroll-to-hash.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";

import { LectureHeader } from "./header.tsx";
import { PrevNext } from "./prev-next.tsx";

type LectureProps = {
  readonly entry: LectureEntry;
  readonly info: CourseInfo;
  readonly lectures: readonly LectureEntry[];
};

/** A saved link with an outdated slug lands on the lecture with the same number (`resolveLecture`). */
export const Component = () => {
  const params = useParams();
  const { info, lectures } = useCourse(params["course"]);
  const { hash, search } = useLocation();
  const resolved = resolveLecture(lectures, params["weekId"] ?? "") ?? notFound();
  return resolved.exact ? (
    <LecturePage entry={resolved.entry} info={info} lectures={lectures} />
  ) : (
    <Navigate
      replace
      to={{ hash, pathname: paths.lecture(info.id, resolved.entry.weekId), search }}
    />
  );
};

const LecturePage = ({ entry, info, lectures }: LectureProps) => {
  const meta = useDocMeta(info.id, entry.weekId);
  const html = useFragment(info.id, entry.weekId);
  const { next, prev } = neighbours(lectures, entry.weekId);

  // Same title as the page shell (`spa-fallback.ts`): the topic alone, the course stays in the header line.
  useDocumentTitle(meta.title);
  useScrollToHash();

  return (
    <NoteLayout
      course={info.id}
      docId={entry.weekId}
      footer={<PrevNext course={info.id} next={next} prev={prev} />}
      header={(minutes) => (
        <LectureHeader
          entry={entry}
          info={info}
          meta={meta}
          minutes={minutes}
          next={next}
          prev={prev}
        />
      )}
      html={html}
      meta={meta}
    />
  );
};
