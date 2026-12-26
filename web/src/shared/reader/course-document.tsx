import type { ReactNode } from "react";

import type { PdfDoc } from "#web/domain/preps.ts";

import { useDocMeta, useFragment } from "#web/api/queries.ts";
import { paths } from "#web/domain/paths.ts";
import { readingMinutes } from "#web/domain/text.ts";
import { DocPage } from "#web/shared/ui/doc-page.tsx";
import { PREP_COLUMN } from "#web/shared/ui/page-layout.ts";
import { PdfLink } from "#web/shared/ui/pdf-link.tsx";
import { DocToc } from "#web/shared/ui/toc/document.tsx";
import { TocSheet } from "#web/shared/ui/toc/sheet.tsx";

import type { SectionView } from "./transform.tsx";

import { FragmentView } from "./fragment-view.tsx";
import { useScrollToHash } from "./use-scroll-to-hash.ts";

type Props = {
  readonly course: string;
  readonly courseName: string;
  /** `theory`, `kr1`, `colloq1`… — the document directory and the PDF name. */
  readonly docId: string;
  /** More PDFs next to the document's own (cheatsheets of a test). */
  readonly downloads?: readonly PdfDoc[];
  /** The table of contents, on the side or in a sheet. */
  readonly hasContents?: boolean;
  /** Offer the document's own PDF. */
  readonly hasPdf?: boolean;
  readonly pageName: string;
  /** Short title for the table of contents when it sits beside the breadcrumb. */
  readonly tocCaption?: string;
  /** Content mounted at the end of a section, by its id: the variant generator in `sec:colloq1:generator`. */
  readonly slots?: ReadonlyMap<string, ReactNode>;
  /** Switches the tabs, beside the title. */
  readonly switcher?: ReactNode;
  readonly variant: "prep" | "theory";
  /** What the open tab shows, on a page split into tabs. */
  readonly view?: SectionView | undefined;
};

const NO_DOWNLOADS: readonly PdfDoc[] = [];

type FilesProps = Pick<Props, "course" | "docId"> & {
  readonly downloads: readonly PdfDoc[];
  readonly hasPdf: boolean;
};

/** Buttons that download the PDFs of a document. */
export const Downloads = ({
  course,
  docs,
}: Pick<Props, "course"> & { readonly docs: readonly PdfDoc[] }) =>
  docs.map((doc) => (
    <PdfLink course={course} docId={doc.docId} key={doc.docId} label={doc.label} variant="button" />
  ));

const Files = ({ course, docId, downloads, hasPdf }: FilesProps) => (
  <>
    <Downloads course={course} docs={downloads} />
    {hasPdf && <PdfLink course={course} docId={docId} variant="button" />}
  </>
);

/** The side column and the sheet of a phone, or neither. */
const useContents = ({
  course,
  docId,
  hasContents = true,
  pageName,
  slots,
  tocCaption = pageName,
}: Props) => {
  const { toc } = useDocMeta(course, docId);
  const html = useFragment(course, docId);
  if (!hasContents) {
    return;
  }
  // The fragment does not hold what is mounted in the slots, so an estimate from it would be far too short.
  const minutes = slots === undefined || slots.size === 0 ? readingMinutes(html) : undefined;
  return {
    aside: <DocToc caption={tocCaption} hasProgress minutes={minutes} toc={toc} />,
    sheet: <TocSheet caption={tocCaption} hasProgress minutes={minutes} toc={toc} />,
  };
};

/** A course-wide document (theory, test preparation): TOC on the side, the fragment, the PDF button. */
export const CourseDocument = (props: Props) => {
  const { course, courseName, docId, downloads = NO_DOWNLOADS, hasPdf = true, pageName } = props;
  const html = useFragment(course, docId);
  const contents = useContents(props);
  useScrollToHash();

  return (
    <DocPage
      actions={
        hasPdf || downloads.length > 0 ? (
          <Files course={course} docId={docId} downloads={downloads} hasPdf={hasPdf} />
        ) : undefined
      }
      aside={contents?.aside}
      besideHeading={props.switcher}
      className={contents === undefined ? PREP_COLUMN : undefined}
      pageName={pageName}
      parentName={courseName}
      parentTo={paths.course(course)}
    >
      <FragmentView
        course={course}
        docId={docId}
        html={html}
        lecture={undefined}
        slots={props.slots}
        variant={props.variant}
        view={props.view}
      />
      {contents?.sheet}
    </DocPage>
  );
};
