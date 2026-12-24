import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";

import { curriculumQuery, pudIndexQuery, usePudPage } from "#web/api/queries.ts";
import { notFound } from "#web/api/use-course.ts";
import { paths } from "#web/domain/paths.ts";
import { PUD_TITLE, pudCategory } from "#web/domain/pud.ts";
import { useScrollToHash } from "#web/shared/reader/use-scroll-to-hash.ts";
import { DocPage } from "#web/shared/ui/doc-page.tsx";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";

import { PudHead } from "./head.tsx";
import { PudSections } from "./sections.tsx";

export const Component = () => {
  const id = useParams()["pudId"] ?? "";
  const index = useQuery(pudIndexQuery).data;
  if (index?.every((entry) => entry.id !== id) === true) {
    notFound();
  }
  const page = usePudPage(id);
  const category = pudCategory(page, useQuery(curriculumQuery).data);
  useDocumentTitle(`${page.title} · План учебной дисциплины`);
  useScrollToHash();

  return (
    <DocPage
      course="pud"
      courseName={PUD_TITLE}
      hero={<PudHead page={page} />}
      hideCurrent
      pageName={page.title}
      parentTo={paths.pudList()}
    >
      <PudSections category={category} page={page} />
    </DocPage>
  );
};
