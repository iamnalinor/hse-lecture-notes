import { useParams } from "react-router";

import { useDocMeta, useFragment } from "#web/api/queries.ts";
import { notFound } from "#web/api/use-course.ts";
import { EXTRA_SCOPE } from "#web/domain/paths.ts";
import { sectionNumbers } from "#web/domain/sections.ts";
import { FragmentView } from "#web/shared/reader/fragment-view.tsx";
import { useScrollToHash } from "#web/shared/reader/use-scroll-to-hash.ts";
import { DocPage } from "#web/shared/ui/doc-page.tsx";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";
import { DocToc } from "#web/shared/ui/toc/document.tsx";
import { TocSheet } from "#web/shared/ui/toc/sheet.tsx";

/** A note outside the course catalog (`extra/<course>/<docId>.md`), opened only by its link. */
export const Component = () => {
  const params = useParams();
  const course = params["course"] ?? notFound();
  const docId = params["docId"] ?? notFound();
  const scope = `${EXTRA_SCOPE}/${course}`;
  const meta = useDocMeta(scope, docId);
  const html = useFragment(scope, docId);
  useDocumentTitle(meta.title);
  useScrollToHash();

  const caption = "Содержание";
  return (
    <DocPage
      aside={<DocToc caption={caption} toc={meta.toc} />}
      course={scope}
      courseName={meta.courseName ?? course}
      heading={meta.title}
      hideByline
      meta={
        <span>
          {meta.courseName ?? course} · {meta.dateRu}
        </span>
      }
      pageName={meta.title}
    >
      <FragmentView
        course={scope}
        docId={docId}
        html={html}
        lecture={meta.lecture}
        sectionNumbers={sectionNumbers(meta.toc, meta.lecture)}
      />
      <TocSheet caption={caption} toc={meta.toc} />
    </DocPage>
  );
};
