import type { ReactNode } from "react";

import { DocumentByline } from "./document-byline.tsx";
import { DOC_ASIDE, DOC_GRID, PAGE_FRAME } from "./page-layout.ts";

type Props = {
  readonly actions?: ReactNode;
  readonly aside?: ReactNode;
  readonly children: ReactNode;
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

/** Frame of a document page: crumbs, title, optional sticky side column and header metadata/actions. */
export const DocPage = ({
  actions,
  aside,
  children,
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
    <div className="min-w-0 pb-20">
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
            <h1 className="my-4 text-headline font-bold tracking-tight text-balance sm:mt-5 sm:text-title1">
              {heading ?? `${pageName}: ${parentName.toLowerCase()}`}
            </h1>
            <div className="flex items-center gap-4 border-b border-rule pb-6 text-footnote text-muted">
              {meta !== undefined && <div className="min-w-0 flex-1">{meta}</div>}
              {actions !== undefined && (
                <span className="ml-auto flex flex-wrap justify-end gap-2.5">{actions}</span>
              )}
            </div>
          </>
        )}
      </header>
      {children}
    </div>
  </div>
);
