import { Link } from "react-router";

import type { LectureEntry } from "#web/domain/schemas.ts";

import { shortDate } from "#web/domain/dates.ts";
import { paths } from "#web/domain/paths.ts";
import { LectureCellLink } from "#web/shared/ui/lecture-cell-link.tsx";
import { PdfLink } from "#web/shared/ui/pdf-link.tsx";
import { SyncedTitle } from "#web/shared/ui/synced-mark.tsx";

type Props = {
  readonly course: string;
  /** Week id of the newest lecture that already took place. */
  readonly current: string | undefined;
  readonly lectures: readonly LectureEntry[];
};

const CELL = "relative border-b border-rule px-2 py-3.5 align-baseline text-body sm:px-3";

export const LectureTable = ({ course, current, lectures }: Props) => (
  <div className="overflow-x-auto">
    <table className="w-full border-collapse">
      <thead>
        <tr>
          {["№", "Дата", "Тема", "PDF"].map((title) => (
            <th
              className={`border-b border-ink/40 px-2 py-2.5 text-left text-footnote font-semibold whitespace-nowrap text-muted sm:px-3 ${title === "Дата" ? "max-sm:hidden" : ""}`}
              key={title}
              scope="col"
            >
              {title}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {lectures.map((lecture) => (
          <tr className="group hover:bg-wash/60" key={lecture.weekId}>
            <td
              className={`${CELL} w-11 font-semibold tabular-nums ${lecture.weekId === current ? "text-def" : "text-muted"}`}
            >
              <LectureCellLink to={paths.lecture(course, lecture.weekId)} />
              {lecture.lecture}
            </td>
            <td
              className={`${CELL} w-17.5 whitespace-nowrap text-muted tabular-nums max-sm:hidden`}
            >
              <LectureCellLink to={paths.lecture(course, lecture.weekId)} />
              {shortDate(lecture.date)}
            </td>
            <td className={CELL}>
              <Link
                className="absolute inset-0 focus-visible:outline-2 focus-visible:outline-brand"
                to={paths.lecture(course, lecture.weekId)}
              >
                <span className="sr-only">{lecture.title}</span>
              </Link>
              <SyncedTitle synced={lecture.synced} title={lecture.title} />
              {/* The date column does not fit on a phone: the date moves under the title. */}
              <span className="mt-1 block text-footnote text-muted tabular-nums sm:hidden">
                {shortDate(lecture.date)}
              </span>
            </td>
            <td className={`${CELL} w-16`}>
              <PdfLink course={course} docId={lecture.weekId} variant="chip" />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);
