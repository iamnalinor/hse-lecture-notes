import type { ReactNode } from "react";

import type { DocMeta } from "#web/domain/schemas.ts";

import { sectionNumbers } from "#web/domain/sections.ts";
import { readingMinutes } from "#web/domain/text.ts";
import { DocToc } from "#web/shared/ui/toc/document.tsx";
import { TocSheet } from "#web/shared/ui/toc/sheet.tsx";

import { FragmentView } from "./fragment-view.tsx";

type Props = {
  readonly course: string;
  readonly docId: string;
  /** Below the text (steps to the neighbouring lectures); it keeps its own bottom margin. */
  readonly footer?: ReactNode;
  /** The header gets the reading time of the whole note. */
  readonly header: (minutes: number) => ReactNode;
  readonly html: string;
  readonly meta: DocMeta;
};

/** A lecture note: contents on the side, the header, the numbered text. */
export const NoteLayout = ({ course, docId, footer, header, html, meta }: Props) => {
  const minutes = readingMinutes(html);
  const caption = "Содержание";
  return (
    <div className="ai-grid mx-auto grid max-w-page justify-center gap-14 px-4 min-[1100px]:grid-cols-[minmax(230px,1fr)_minmax(0,860px)] sm:px-8">
      <div className="ai-toc sticky top-6 hidden max-h-[calc(100vh-3rem)] self-start overflow-y-auto pt-14 min-[1100px]:block">
        <DocToc caption={caption} minutes={minutes} toc={meta.toc} />
      </div>
      <div className={footer === undefined ? "min-w-0 pb-20" : "min-w-0"}>
        {header(minutes)}
        <FragmentView
          course={course}
          docId={docId}
          html={html}
          lecture={meta.lecture}
          sectionNumbers={sectionNumbers(meta.toc, meta.lecture)}
        />
        {footer}
        <TocSheet caption={caption} minutes={minutes} toc={meta.toc} />
      </div>
    </div>
  );
};
