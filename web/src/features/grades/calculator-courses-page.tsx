import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "react-router";

import { curriculumQuery, pudIndexQuery } from "#web/api/queries.ts";
import { paths } from "#web/domain/paths.ts";
import { pudBlocks, type PudIndexEntry } from "#web/domain/pud.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";

const CourseLink = ({ entry }: { readonly entry: PudIndexEntry }) => (
  <Link
    className="flex min-h-12 items-center rounded-lg border border-rule bg-card px-4 py-2.5 text-body/snug font-semibold text-ink no-underline transition-colors hover:bg-wash"
    to={paths.calculator(entry.id)}
  >
    {entry.title}
  </Link>
);

/** The calculator without a course: the course is chosen first. */
export const Component = () => {
  const { data: index } = useSuspenseQuery(pudIndexQuery);
  const { data: curriculum } = useSuspenseQuery(curriculumQuery);
  useDocumentTitle("Калькулятор оценки");
  const graded = index.filter((entry) => entry.hasGrading);

  return (
    <div className="mx-auto max-w-page px-4 py-6 sm:px-8 sm:pb-10 lg:pt-12">
      <h1 className="text-large leading-[1.12] font-bold tracking-tight sm:text-display">
        Калькулятор оценки
      </h1>
      <p className="mt-3 mb-8 text-body text-muted">Выбери курс</p>
      <div className="space-y-8">
        {pudBlocks(graded, curriculum).map((block) => (
          <section aria-labelledby={`courses-${block.id}`} key={block.id}>
            <h2
              className="mb-3 text-title3 font-bold tracking-tight text-ink"
              id={`courses-${block.id}`}
            >
              {block.title}
            </h2>
            <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {block.rows
                .flatMap((row) => (row.kind === "course" ? [row.entry] : row.entries))
                .map((entry) => (
                  <li key={entry.id}>
                    <CourseLink entry={entry} />
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
};
