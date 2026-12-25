import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";

import type { Catalog } from "#web/domain/schemas.ts";

import { catalogQuery } from "#web/api/queries.ts";
import { COURSE_DOCS, isCourseDoc } from "#web/domain/course-docs.ts";
import { findCourse } from "#web/domain/courses.ts";
import { findLegalDoc, LEGAL_CRUMB, LEGAL_SCOPE } from "#web/domain/legal.ts";
import { extraDocLabel } from "#web/domain/paths.ts";
import { isPrepId, prepGoal, prepTopicName } from "#web/domain/preps.ts";
import { PUD_SCOPE } from "#web/domain/pud.ts";
import { hitPath, type SearchHit, type SnippetPart } from "#web/domain/search.ts";
import { TexMath } from "#web/shared/reader/tex-math.tsx";
import { TexText } from "#web/shared/reader/tex-text.tsx";
import { OverflowFade } from "#web/shared/ui/overflow-fade.tsx";

import { resultId } from "./result-id.ts";

type Props = {
  readonly active: number;
  readonly hits: readonly SearchHit[];
  readonly onHover: (index: number) => void;
  readonly onPick: () => void;
};

const Part = ({ part }: { readonly part: SnippetPart }) => {
  if (part.kind === "math") {
    return <TexMath display={false} tex={part.value} />;
  }
  return part.kind === "mark" ? (
    <mark className="rounded-sm bg-def-soft px-px text-ink">{part.value}</mark>
  ) : (
    <>{part.value}</>
  );
};

const Snippet = ({ parts }: { readonly parts: readonly SnippetPart[] }) =>
  parts.map((part, index) => (
    // eslint-disable-next-line @eslint-react/no-array-index-key -- parts of a fixed string, never reordered
    <Part key={index} part={part} />
  ));

const docLabel = (hit: SearchHit, catalog: Catalog | undefined): string => {
  if (isCourseDoc(hit.doc)) {
    return COURSE_DOCS[hit.doc];
  }
  if (isPrepId(hit.doc)) {
    const prep = catalog?.preps[hit.course]?.find((entry) => entry.id === hit.doc);
    return prepTopicName(prepGoal(hit.doc, prep?.quizNumber), prep?.topic);
  }
  return hit.courseName === undefined
    ? `Лекция ${String(hit.lecture)}`
    : extraDocLabel(hit.lecture);
};

const placeOf = (hit: SearchHit, catalog: Catalog | undefined): string => {
  if (hit.course === LEGAL_SCOPE) {
    const title = findLegalDoc(catalog?.legal, hit.doc)?.shortTitle ?? hit.doc;
    return `${LEGAL_CRUMB} ·\u{A0}${title}`;
  }
  if (hit.course === PUD_SCOPE) {
    return `ПУД ·\u{A0}${hit.courseName ?? hit.doc}`;
  }
  const course = hit.courseName ?? findCourse(hit.course)?.short ?? hit.course;
  return `${course} ·\u{A0}${docLabel(hit, catalog)}`;
};

export const SearchResults = ({ active, hits, onHover, onPick }: Props) => {
  // already loaded by the page behind the search; without it a quiz is named without its number
  const catalog = useQuery({ ...catalogQuery, throwOnError: false }).data;
  return (
    <ul className="p-2" id="search-results" role="listbox">
      {hits.map((hit, index) => (
        <li
          aria-selected={index === active}
          className="rounded-lg aria-selected:bg-wash"
          id={resultId(index)}
          key={`${hit.course}/${hit.doc}#${hit.anchor}`}
          role="option"
        >
          <Link
            className="block px-3 py-2.5 text-ink no-underline"
            onClick={onPick}
            onMouseMove={() => {
              onHover(index);
            }}
            tabIndex={-1}
            to={hitPath(hit)}
          >
            <small className="block text-caption text-muted">{placeOf(hit, catalog)}</small>
            <span className="block text-subhead font-semibold">
              <TexText text={hit.heading} />
            </span>
            {hit.snippet.length > 0 && (
              <OverflowFade className="mt-0.5 text-footnote/snug text-muted" fillLastLine lines={2}>
                <Snippet parts={hit.snippet} />
              </OverflowFade>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
};
