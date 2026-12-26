import { useSuspenseQuery } from "@tanstack/react-query";

import { curriculumQuery, pudIndexQuery } from "#web/api/queries.ts";
import { pudBlocks } from "#web/domain/pud.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";

import { CourseDirectory } from "./course-directory.tsx";

/** The calculator without a course: the course is chosen first. */
export const Component = () => {
  const { data: index } = useSuspenseQuery(pudIndexQuery);
  const { data: curriculum } = useSuspenseQuery(curriculumQuery);
  useDocumentTitle("Калькулятор оценки");

  return (
    <div className="mx-auto max-w-page px-4 py-6 sm:px-8 sm:pb-10 lg:pt-12">
      <h1 className="mb-10 text-large leading-[1.12] font-bold tracking-tight sm:text-display">
        Калькулятор оценки
      </h1>
      <CourseDirectory
        blocks={pudBlocks(
          index.filter((entry) => entry.hasGrading),
          curriculum,
        )}
        place="page"
      />
    </div>
  );
};
