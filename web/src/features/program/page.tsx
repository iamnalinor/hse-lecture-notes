import { useParams } from "react-router";

import { notFound, useCourse } from "#web/api/use-course.ts";
import { COURSE_DOCS, courseDocTitle } from "#web/domain/course-docs.ts";
import { CourseDocument } from "#web/shared/reader/course-document.tsx";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";

export const Component = () => {
  const { hasProgram, info } = useCourse(useParams()["course"]);
  useDocumentTitle(courseDocTitle(info.name, "program")); // same title as the page shell
  if (!hasProgram) {
    notFound();
  }

  return (
    <CourseDocument
      course={info.id}
      courseName={info.name}
      docId="program"
      pageName={COURSE_DOCS.program}
      variant="program"
    />
  );
};
