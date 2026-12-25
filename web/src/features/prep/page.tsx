import { useMemo } from "react";
import { useLocation, useParams } from "react-router";

import { notFound, useCourse } from "#web/api/use-course.ts";
import { cheatsheetDocs, prepGoal, prepName } from "#web/domain/preps.ts";
import { CourseDocument } from "#web/shared/reader/course-document.tsx";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";

import { TicketGenerator } from "./tickets/generator.tsx";

/**
A prep page (`content/prep/<course>/<prep>.md`): the facts of the event, the generator, materials. The
generator is mounted in the section `sec:<prep>:generator` when the page has a bank (`<prep>-bank.yaml` →
`bank` in the catalog). A quiz has problem types instead; archived pages keep their older layouts.
*/
export const Component = () => {
  const { info, preps } = useCourse(useParams()["course"]);
  const id =
    useLocation()
      .pathname.split("/")
      .findLast((part) => part !== "") ?? "";
  const prep = preps.find((entry) => entry.id === id) ?? notFound();
  const name = prepName(prep.id, prep.quizNumber);
  useDocumentTitle(prep.title); // same title as the page shell (`spa-fallback.ts`)
  const hasBank = prep.bank === true;
  const slots = useMemo(
    () =>
      new Map(
        hasBank
          ? [
              [
                `sec:${prep.id}:generator`,
                <TicketGenerator course={info.id} key="generator" prepId={prep.id} />,
              ],
            ]
          : [],
      ),
    [hasBank, info.id, prep.id],
  );

  return (
    <CourseDocument
      course={info.id}
      courseName={info.name}
      docId={prep.id}
      downloads={cheatsheetDocs(prep)}
      hasPdf={prep.pdf !== false}
      pageName={prepGoal(prep.id, prep.quizNumber)}
      slots={slots}
      tocCaption={name}
      variant="prep"
    />
  );
};
