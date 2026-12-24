import type { ReactNode } from "react";

import { Link } from "react-router";

import type { PdfDoc } from "#web/domain/preps.ts";

import { paths } from "#web/domain/paths.ts";

import { BUTTON_SECONDARY } from "./button.ts";
import { DocumentByline } from "./document-byline.tsx";
import { DOC_ASIDE, DOC_GRID, PAGE_FRAME } from "./page-layout.ts";
import { PdfLink } from "./pdf-link.tsx";

type Props = {
  readonly actions?: ReactNode;
  readonly aside?: ReactNode;
  readonly children: ReactNode;
  readonly course: string;
  readonly courseName: string;
  /** More PDFs next to the main one (cheatsheets of a test). */
  readonly downloads?: readonly PdfDoc[] | undefined;
  /** Explicit page title; defaults to `{pageName}: {courseName.toLowerCase()}`. */
  readonly heading?: string | undefined;
  /** The page's own title block in place of the heading, the metadata and the actions. */
  readonly hero?: ReactNode;
  /** Leave only the way back above the heading when the heading repeats the page name. */
  readonly hideCurrent?: boolean;
  readonly jump?: undefined | { readonly hash: string; readonly label: string };
  /** Metadata line shown on the left side of the header rule (e.g. effective dates). */
  readonly meta?: ReactNode;
  readonly pageName: string;
  /** Custom parent route for crumbs when the section is not a course. */
  readonly parentTo?: string | undefined;
  /** Document id of the PDF; omit when the page has none. */
  readonly pdfDoc?: string | undefined;
};

const NO_DOWNLOADS: readonly PdfDoc[] = [];

const DocPageActions = ({
  actions,
  course,
  downloads,
  jump,
  pdfDoc,
}: Pick<Props, "actions" | "course" | "jump" | "pdfDoc"> & {
  readonly downloads: readonly PdfDoc[];
}) => {
  if (pdfDoc === undefined && actions === undefined) {
    return null;
  }
  return (
    <span className="ml-auto flex flex-wrap justify-end gap-2.5">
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
      {pdfDoc !== undefined && <PdfLink course={course} docId={pdfDoc} variant="button" />}
      {actions}
    </span>
  );
};

/** Frame of a document page: crumbs, title, optional sticky side column and header metadata/actions. */
export const DocPage = ({
  actions,
  aside,
  children,
  course,
  courseName,
  downloads = NO_DOWNLOADS,
  heading,
  hero,
  hideCurrent = false,
  jump,
  meta,
  pageName,
  parentTo,
  pdfDoc,
}: Props) => (
  <div className={aside === undefined ? PAGE_FRAME : DOC_GRID}>
    {aside !== undefined && <div className={DOC_ASIDE}>{aside}</div>}
    <div className="min-w-0 pb-20">
      <header>
        <nav aria-label="Навигация" className="flex items-center pt-6 lg:pt-12">
          <DocumentByline
            current={hideCurrent ? undefined : pageName}
            parentName={courseName}
            parentTo={parentTo ?? paths.course(course)}
          />
        </nav>
        {hero ?? (
          <>
            <h1 className="my-4 text-headline font-bold tracking-tight text-balance sm:mt-5 sm:text-title1">
              {heading ?? `${pageName}: ${courseName.toLowerCase()}`}
            </h1>
            <div className="flex items-center gap-4 border-b border-rule pb-6 text-footnote text-muted">
              {meta !== undefined && <div className="min-w-0 flex-1">{meta}</div>}
              <DocPageActions
                actions={actions}
                course={course}
                downloads={downloads}
                jump={jump}
                pdfDoc={pdfDoc}
              />
            </div>
          </>
        )}
      </header>
      {children}
    </div>
  </div>
);
