import type { CourseId, CourseInfo } from "../src/domain/courses.ts";
import type { Catalog } from "../src/domain/schemas.ts";
import type { SitePage } from "../src/domain/seo.ts";
import type { CourseContents } from "./og/common.ts";

import { COURSE_DOC_DESCRIPTIONS, COURSE_DOCS, courseDocTitle } from "../src/domain/course-docs.ts";
import {
  LEGAL_CRUMB,
  LEGAL_DESCRIPTION,
  LEGAL_SCOPE,
  LEGAL_TITLE,
  shortenLegalHeading,
} from "../src/domain/legal.ts";
import { pdfFile } from "../src/domain/paths.ts";
import { isPrepId, prepDescription, prepGoal } from "../src/domain/preps.ts";

export type SourceDates = { readonly created: string; readonly modified: string };

export const newest = (pages: readonly SitePage[]): string | undefined =>
  pages
    .map((page) => page.modified)
    .filter((date) => date !== undefined)
    .toSorted((a, b) => Date.parse(b) - Date.parse(a))[0];

const withDates = (dates: ReadonlyMap<string, SourceDates>, page: SitePage): SitePage => {
  const known = page.source === undefined ? undefined : dates.get(page.source);
  return known === undefined ? page : { ...page, ...known };
};

type CoursePagesContext = {
  readonly catalog: Catalog;
  readonly contents: ReadonlyMap<CourseId, CourseContents>;
  readonly dates: ReadonlyMap<string, SourceDates>;
};

/** Pages of one course, the course page first. */
export const coursePages = (
  courseInfo: CourseInfo,
  { catalog, contents, dates }: CoursePagesContext,
): SitePage[] => {
  const { id: course, name, summary } = courseInfo;
  const coursePage: SitePage = {
    crumbs: [],
    description: `Конспекты лекций по курсу «${name}», ПИ ФКН ВШЭ 2026/27. ${summary}`,
    image: course,
    name,
    pdf: undefined,
    route: course,
    source: undefined,
  };
  const inCourse = { crumbs: [{ name, route: course }], image: course };
  // The document's name is the same in every course, so the course name is the cover's title.
  const docs = (contents.get(course)?.docs ?? []).map((doc) => ({
    ...inCourse,
    cover: { note: COURSE_DOCS[doc], title: name },
    description: `${name}: ${COURSE_DOC_DESCRIPTIONS[doc]}`,
    name: courseDocTitle(name, doc),
    pdf: `pdf/${pdfFile(course, doc)}`,
    route: `${course}/${doc}`,
    source: `${doc}/${course}.md`,
  }));
  const preps = (catalog.preps[course] ?? []).map(({ id, title }) => ({
    ...inCourse,
    cover: { note: name, title: isPrepId(id) && !id.startsWith("quiz_") ? prepGoal(id) : title },
    description: `${name}: ${prepDescription(id)}`,
    name: title,
    pdf: `pdf/${pdfFile(course, id)}`,
    route: `${course}/${id}`,
    source: `prep/${course}/${id}.md`,
  }));
  const lectures = (catalog.lectures[course] ?? []).map(({ lecture, title, weekId }) => ({
    ...inCourse,
    cover: { note: `${name} · Лекция ${String(lecture)}`, title },
    description: `Конспект лекции ${String(lecture)} по курсу «${name}» (ПИ ФКН ВШЭ): ${title}`,
    name: `${name}, лекция ${String(lecture)}: ${title}`,
    pdf: `pdf/${pdfFile(course, weekId)}`,
    route: `${course}/${weekId}`,
    source: `notes/${course}/${weekId}.md`,
  }));
  const children = [...lectures, ...docs, ...preps].map((page) => withDates(dates, page));
  return [{ ...coursePage, modified: newest(children) }, ...children];
};

/** Pages of the HSE legal documents section, the hub first. */
export const legalPages = (
  catalog: Catalog,
  dates: ReadonlyMap<string, SourceDates>,
): SitePage[] => {
  const hub: SitePage = {
    cover: { note: "НИУ ВШЭ", title: LEGAL_TITLE },
    crumbs: [],
    description: LEGAL_DESCRIPTION,
    image: "site",
    name: LEGAL_TITLE,
    pdf: undefined,
    route: LEGAL_SCOPE,
    source: undefined,
  };
  const children = catalog.legal.documents.map((doc) => {
    const name = shortenLegalHeading(doc.officialTitle);
    return withDates(dates, {
      cover: { note: LEGAL_TITLE, title: doc.shortTitle },
      crumbs: [{ name: LEGAL_CRUMB, route: LEGAL_SCOPE }],
      description: `${doc.shortTitle}: ${doc.summary === "" ? name : doc.summary}`,
      image: "site",
      name,
      pdf: undefined,
      route: `${LEGAL_SCOPE}/${doc.slug}`,
      source: `${LEGAL_SCOPE}/${doc.slug}.md`,
    });
  });
  return children.length === 0 ? [] : [{ ...hub, modified: newest(children) }, ...children];
};
