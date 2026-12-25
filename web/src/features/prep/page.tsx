import { useMemo } from "react";
import { useLocation, useParams } from "react-router";

import { notFound, useCourse } from "#web/api/use-course.ts";
import { cheatsheetDocs, hasVariants, prepGoal, prepName } from "#web/domain/preps.ts";
import { CourseDocument } from "#web/shared/reader/course-document.tsx";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";

import { TicketGenerator } from "./tickets/generator.tsx";

/**
Preparation for a test (`content/prep/<course>/krN.md`: topics, methods, problems with hidden answers), a
colloquium (`colloqN.md`: definitions, theorems, proof outlines) or a quiz (`quiz_<slug>.md`: a few
problem types, numbered by `quiz_number`, topic `quiz_topic`). A page with a ticket bank
(`colloqN-bank.yaml` → `bank` in the catalog) hosts the ticket generator in its section
`sec:<prep>:generator` (in the PDF that section is a link to the site).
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
      jump={
        hasBank
          ? {
              hash: "ticket-generator",
              label: hasVariants(prep.id) ? "К генератору вариантов" : "К генератору билетов",
            }
          : undefined
      }
      pageName={prepGoal(prep.id, prep.quizNumber)}
      slots={slots}
      tocCaption={name}
      variant="prep"
    />
  );
};
