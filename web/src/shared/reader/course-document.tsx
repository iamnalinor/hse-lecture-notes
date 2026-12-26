import type { ReactNode } from "react";

import type { PdfDoc } from "#web/domain/preps.ts";
import type { TocItem } from "#web/domain/schemas.ts";

import { useDocMeta, useFragment } from "#web/api/queries.ts";
import { paths } from "#web/domain/paths.ts";
import { readingMinutes } from "#web/domain/text.ts";
import { DocPage } from "#web/shared/ui/doc-page.tsx";
import { PdfLink } from "#web/shared/ui/pdf-link.tsx";
import { DocToc } from "#web/shared/ui/toc/document.tsx";
import { TocSheet } from "#web/shared/ui/toc/sheet.tsx";

import type { SectionView } from "./transform.tsx";

import { FragmentView } from "./fragment-view.tsx";
import { useScrollToHash } from "./use-scroll-to-hash.ts";

/** The open tab of a page split into tabs. */
type OpenTab = {
  readonly toc: readonly TocItem[];
  readonly view: SectionView;
};

type Props = {
  readonly course: string;
  readonly courseName: string;
  /** `theory`, `kr1`, `colloq1`… — the document directory and the PDF name. */
  readonly docId: string;
  /** More PDFs next to the document's own (cheatsheets of a test). */
  readonly downloads?: readonly PdfDoc[];
  /** Offer the document's own PDF. */
  readonly hasPdf?: boolean;
  readonly pageName: string;
  /** Short title for the table of contents when it sits beside the breadcrumb. */
  readonly tocCaption?: string;
  /** Content mounted at the end of a section, by its id: the ticket generator in `sec:colloq1:generator`. */
  readonly slots?: ReadonlyMap<string, ReactNode>;
  /** Switches the tabs, above the text. */
  readonly switcher?: ReactNode;
  readonly tab?: OpenTab | undefined;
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
  pageName,
  slots,
  switcher,
  tab,
  tocCaption = pageName,
  variant,
}: Props) => {
  const meta = useDocMeta(course, docId);
  const html = useFragment(course, docId);
  const toc = tab?.toc ?? meta.toc;
  useScrollToHash();
  // The fragment does not hold what is mounted in the slots, so an estimate from it would be far too short.
  const minutes = slots === undefined || slots.size === 0 ? readingMinutes(html) : undefined;

  return (
    <DocPage
      actions={
        <>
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
      aside={<DocToc caption={tocCaption} hasProgress minutes={minutes} toc={toc} />}
      pageName={pageName}
      parentName={courseName}
      parentTo={paths.course(course)}
    >
      {switcher}
      <FragmentView
        course={course}
        docId={docId}
        html={html}
        lecture={undefined}
        slots={slots}
        variant={variant}
        view={tab?.view}
      />
      <TocSheet caption={tocCaption} hasProgress minutes={minutes} toc={toc} />
    </DocPage>
  );
};
