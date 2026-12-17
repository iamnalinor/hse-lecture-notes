import { useParams } from "react-router";

import { useDocMeta, useFragment } from "#web/api/queries.ts";
import { notFound } from "#web/api/use-course.ts";
import { EXTRA_SCOPE, extraDocLabel } from "#web/domain/paths.ts";
import { NoteLayout } from "#web/shared/reader/note-layout.tsx";
import { useScrollToHash } from "#web/shared/reader/use-scroll-to-hash.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";

/**
A note outside the course catalog (`extra/<course>/<docId>.md`), laid out as a lecture: its course has
no page, so the course name in the top row is not a link and there are no neighbours to step to.
*/
export const Component = () => {
  const params = useParams();
  const course = params["course"] ?? notFound();
  const docId = params["docId"] ?? notFound();
  const scope = `${EXTRA_SCOPE}/${course}`;
  const meta = useDocMeta(scope, docId);
  const html = useFragment(scope, docId);
  useDocumentTitle(meta.title);
  useScrollToHash();

  return (
    <NoteLayout
      course={scope}
      docId={docId}
      header={(minutes) => (
        <header>
          <p className="pt-6 text-subhead text-pretty text-muted lg:pt-12">
            {meta.courseName ?? course}{" "}
            <span aria-hidden="true" className="px-1 text-faint">
              /&nbsp;
            </span>
            {/* The number and the date wrap together: a line never starts with the dot. */}
            <span className="whitespace-nowrap">
              <span className="font-semibold text-ink">{extraDocLabel(meta.lecture)}</span>
              <span aria-hidden="true"> · </span>
              {meta.dateRu}
            </span>
          </p>
          <h1 className="my-4 text-headline font-bold tracking-tight text-balance sm:mt-5 sm:text-title1">
            {meta.title}
          </h1>
          <p className="text-footnote text-muted">~{minutes} мин чтения</p>
        </header>
      )}
      html={html}
      meta={meta}
    />
  );
};
