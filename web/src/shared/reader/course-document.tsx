import type { ReactNode } from "react";

import { Link } from "react-router";

import type { PdfDoc } from "#web/domain/preps.ts";

import { useDocMeta, useFragment } from "#web/api/queries.ts";
import { paths } from "#web/domain/paths.ts";
import { readingMinutes } from "#web/domain/text.ts";
import { BUTTON_SECONDARY } from "#web/shared/ui/button.ts";
import { DocPage } from "#web/shared/ui/doc-page.tsx";
import { PdfLink } from "#web/shared/ui/pdf-link.tsx";
import { DocToc } from "#web/shared/ui/toc/document.tsx";
import { TocSheet } from "#web/shared/ui/toc/sheet.tsx";

import { FragmentView } from "./fragment-view.tsx";
import { useScrollToHash } from "./use-scroll-to-hash.ts";

type Props = {
  readonly course: string;
  readonly courseName: string;
  /** `theory`, `kr1`, `colloq1`… — the document directory and the PDF name. */
  readonly docId: string;
  /** More PDFs next to the document's own (cheatsheets of a test). */
  readonly downloads?: readonly PdfDoc[];
  /** Offer the document's own PDF. */
  readonly hasPdf?: boolean;
  /** Link next to the PDF button to a section of the page. */
  readonly jump?: undefined | { readonly hash: string; readonly label: string };
  readonly pageName: string;
  /** Short title for the table of contents when it sits beside the breadcrumb. */
  readonly tocCaption?: string;
  /** Content mounted at the end of a section, by its id: the ticket generator in `sec:colloq1:generator`. */
  readonly slots?: ReadonlyMap<string, ReactNode>;
  readonly variant: "prep" | "theory";
};

const NO_DOWNLOADS: readonly PdfDoc[] = [];

/** A course-wide document (theory, test preparation): TOC on the side, the fragment, the PDF button. */
export const CourseDocument = ({
  course,
  courseName,
  docId,
  downloads = NO_DOWNLOADS,
  hasPdf = true,
  jump,
  pageName,
  slots,
  tocCaption = pageName,
  variant,
}: Props) => {
  const meta = useDocMeta(course, docId);
  const html = useFragment(course, docId);
  useScrollToHash();

  return (
    <DocPage
      actions={
        <>
          {jump !== undefined && (
            <Link className={BUTTON_SECONDARY} to={{ hash: jump.hash }}>
              {jump.label}
            </Link>
          )}
          {downloads.map((doc) => (
            <PdfLink
              course={course}
              docId={doc.docId}
              key={doc.docId}
              label={doc.label}
              variant="button"
            />
          ))}
          {hasPdf && <PdfLink course={course} docId={docId} variant="button" />}
        </>
      }
      aside={<DocToc caption={tocCaption} minutes={readingMinutes(html)} toc={meta.toc} />}
      pageName={pageName}
      parentName={courseName}
      parentTo={paths.course(course)}
    >
      <FragmentView
        course={course}
        docId={docId}
        html={html}
        lecture={undefined}
        slots={slots}
        variant={variant}
      />
      <TocSheet caption={tocCaption} minutes={readingMinutes(html)} toc={meta.toc} />
    </DocPage>
  );
};
