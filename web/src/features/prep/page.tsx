import { type ReactNode, useMemo } from "react";
import { useLocation, useParams } from "react-router";

import { useDocMeta } from "#web/api/queries.ts";
import { notFound, useCourse } from "#web/api/use-course.ts";
import { cheatsheetDocs, prepGoal, prepName } from "#web/domain/preps.ts";
import { CourseDocument } from "#web/shared/reader/course-document.tsx";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";

import { TicketGenerator } from "./tickets/generator.tsx";
import { QuestionList } from "./tickets/question-list.tsx";

/**
A prep page (`content/prep/<course>/<prep>.md`): the facts of the event, the generator, materials,
the theory questions with answers. When the page has a bank (`<prep>-bank.yaml` → `bank` in the catalog), the
generator is mounted in the section `sec:<prep>:generator` and the list of a kind in `sec:<prep>:all-<kind>`.
A quiz has problem types instead; archived pages keep their older layouts.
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
  const { toc } = useDocMeta(info.id, prep.id);
  const slots = useMemo((): ReadonlyMap<string, ReactNode> => {
    if (!hasBank) {
      return new Map();
    }
    const props = { course: info.id, prepId: prep.id };
    const list = `sec:${prep.id}:all-`;
    return new Map([
      [`sec:${prep.id}:generator`, <TicketGenerator key="generator" {...props} />],
      ...toc
        .filter(({ id: section }) => section.startsWith(list))
        .map(({ id: section, text }): [string, ReactNode] => [
          section,
          <QuestionList key={section} kind={section.slice(list.length)} title={text} {...props} />,
        ]),
    ]);
  }, [hasBank, info.id, prep.id, toc]);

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
