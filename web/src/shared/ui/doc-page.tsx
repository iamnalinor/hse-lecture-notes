import type { ReactNode } from "react";

import { DocumentByline } from "./document-byline.tsx";
import { DOC_ASIDE, DOC_GRID, PAGE_FRAME } from "./page-layout.ts";

type Props = {
  readonly actions?: ReactNode;
  readonly aside?: ReactNode;
  /** Beside the heading; under it on a phone. */
  readonly besideHeading?: ReactNode;
  readonly children: ReactNode;
  /** Classes of the text column. */
  readonly className?: string | undefined;
  /** Explicit page title; defaults to `{pageName}: {parentName.toLowerCase()}`. */
  readonly heading?: string | undefined;
  /** The page's own title block in place of the heading, the metadata and the actions. */
  readonly hero?: ReactNode;
  /** Leave only the way back above the heading when the heading repeats the page name. */
  readonly hideCurrent?: boolean;
  /** Metadata line shown on the left side of the header rule (e.g. effective dates). */
  readonly meta?: ReactNode;
  readonly pageName: string;
  /** The course or the section the page belongs to. */
  readonly parentName: string;
  readonly parentTo: string;
};

/** The metadata and the files of the document above a rule; a page without them has no rule either. */
const InfoRow = ({ actions, meta }: Pick<Props, "actions" | "meta">) =>
  (meta !== undefined || (actions !== undefined && actions !== false)) && (
    <div className="flex items-center gap-4 border-b border-rule pb-6 text-footnote text-muted">
      {meta !== undefined && <div className="min-w-0 flex-1">{meta}</div>}
      {actions !== undefined && actions !== false && (
        <span className="ml-auto flex flex-wrap justify-end gap-2.5">{actions}</span>
      )}
    </div>
  );

/** Frame of a document page: crumbs, title, optional sticky side column and header metadata/actions. */
export const DocPage = ({
  actions,
  aside,
  besideHeading,
  children,
  className = "min-w-0",
  heading,
  hero,
  hideCurrent = false,
  meta,
  pageName,
  parentName,
  parentTo,
}: Props) => (
  <div className={aside === undefined ? PAGE_FRAME : DOC_GRID}>
    {aside !== undefined && <div className={DOC_ASIDE}>{aside}</div>}
    <div className={`${className} pb-20`}>
      <header>
        <nav aria-label="Навигация" className="flex items-center pt-6 lg:pt-12">
          <DocumentByline
            current={hideCurrent ? undefined : pageName}
            parentName={parentName}
            parentTo={parentTo}
          />
        </nav>
        {hero ?? (
          <>
            <div className="my-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-4 sm:mt-5">
              <h1 className="m-0 text-headline font-bold tracking-tight text-balance sm:text-title1">
                {heading ?? `${pageName}: ${parentName.toLowerCase()}`}
              </h1>
              {besideHeading}
            </div>
            <InfoRow actions={actions} meta={meta} />
          </>
        )}
      </header>
      {children}
    </div>
  </div>
);
