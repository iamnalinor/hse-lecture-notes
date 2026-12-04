import type { CourseId, CourseInfo } from "../src/domain/courses.ts";
import type { Catalog, LectureEntry, PrepEntry } from "../src/domain/schemas.ts";
import type { SitePage } from "../src/domain/seo.ts";
import type { CourseContents } from "./og/common.ts";

import {
  COURSE_DOC_DESCRIPTIONS,
  COURSE_DOCS,
  type CourseDocId,
  courseDocTitle,
} from "../src/domain/course-docs.ts";
import { LEGAL_CRUMB, LEGAL_DESCRIPTION, LEGAL_SCOPE, LEGAL_TITLE } from "../src/domain/legal.ts";
import { pdfFile } from "../src/domain/paths.ts";
import { isPrepId, prepDescription, prepGoal } from "../src/domain/preps.ts";

export type SourceDates = { readonly created: string; readonly modified: string };

/** The extreme known date of a kind among the pages: the latest `modified`, the earliest `created`. */
const dateEdge = (
  pages: readonly SitePage[],
  kind: "created" | "modified",
  sign: -1 | 1,
): string | undefined =>
  pages
    .map((page) => page[kind])
    .filter((date) => date !== undefined)
    .toSorted((a, b) => sign * (Date.parse(a) - Date.parse(b)))[0];

/** The latest `modified` of the pages, for the page that collects them. */
export const newest = (pages: readonly SitePage[]): string | undefined =>
  dateEdge(pages, "modified", -1);

/** The earliest `created` of the pages. */
export const oldest = (pages: readonly SitePage[]): string | undefined =>
  dateEdge(pages, "created", 1);

const withDates = (dates: ReadonlyMap<string, SourceDates>, page: SitePage): SitePage => {
  const known = page.source === undefined ? undefined : dates.get(page.source);
  return known === undefined ? page : { ...page, ...known };
};

/**
Phrases for the `keywords` meta tag (Yandex alone reads it): the given ones without repeats, at
most six.
*/
export const pageKeywords = (...phrases: readonly (string | undefined)[]): string[] => {
  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const phrase of phrases) {
    if (phrase === undefined || phrase === "") {
      continue;
    }
    const key = phrase.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    keywords.push(phrase);
  }
  return keywords.slice(0, 6);
};

const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

/**
The first sentence of a lecture topic as one phrase. Past 50 characters it keeps the leading
comma-separated items that fit.
*/
const keyPhrase = (topic: string): string => {
  const sentence = topic.split(". ", 1)[0] ?? topic;
  if (sentence.length <= 50) {
    return sentence;
  }
  const kept: string[] = [];
  for (const item of sentence.split(", ")) {
    if (kept.length > 0 && `${kept.join(", ")}, ${item}`.length > 50) {
      break;
    }
    kept.push(item);
  }
  return kept.join(", ");
};

type CoursePagesContext = {
  readonly catalog: Catalog;
  readonly contents: ReadonlyMap<CourseId, CourseContents>;
  readonly dates: ReadonlyMap<string, SourceDates>;
};

/** What every page of a course shares: the course in its crumbs and on its picture. */
type InCourse = { readonly course: CourseId; readonly name: string; readonly short: string };

/** The course-wide documents of a course, undated. */
const courseDocPages = (
  { course, name, short }: InCourse,
  docs: readonly CourseDocId[],
): SitePage[] =>
  docs.map((doc) => ({
    // The document's name is the same in every course, so the course name is the cover's title.
    cover: { note: COURSE_DOCS[doc], title: name },
    crumbs: [{ name, route: course }],
    description: `${name}: ${COURSE_DOC_DESCRIPTIONS[doc]}`,
    image: course,
    keywords: pageKeywords(
      name,
      short,
      ...(doc === "program"
        ? ["план учебной дисциплины", "ПУД", "формула оценки"]
        : ["теория", "определения и теоремы"]),
    ),
    name: courseDocTitle(name, doc),
    pdf: `pdf/${pdfFile(course, doc)}`,
    route: `${course}/${doc}`,
    source: `${doc}/${course}.md`,
  }));

/** The preparation pages of a course, undated. */
const prepPages = ({ course, name, short }: InCourse, preps: readonly PrepEntry[]): SitePage[] =>
  preps.map(({ id, quizNumber, title, topic }) => ({
    cover: { note: name, title: isPrepId(id) && !id.startsWith("quiz_") ? prepGoal(id) : title },
    crumbs: [{ name, route: course }],
    description: `${name}: ${prepDescription(id)}`,
    image: course,
    keywords: pageKeywords(
      name,
      short,
      lowerFirst(prepGoal(id, quizNumber)),
      topic === undefined ? undefined : lowerFirst(topic),
      "задачи",
    ),
    name: title,
    pdf: `pdf/${pdfFile(course, id)}`,
    route: `${course}/${id}`,
    source: `prep/${course}/${id}.md`,
  }));

/** The lecture pages of a course, undated. */
const lecturePages = (
  { course, name, short }: InCourse,
  lectures: readonly LectureEntry[],
): SitePage[] =>
  lectures.map(({ lecture, title, weekId }) => ({
    cover: { note: `${name} · Лекция ${String(lecture)}`, title },
    crumbs: [{ name, route: course }],
    description: `Конспект лекции ${String(lecture)} по курсу «${name}» (ПИ ФКН ВШЭ): ${title}`,
    image: course,
    keywords: pageKeywords(short, `лекция ${String(lecture)}`, keyPhrase(title), name),
    name: `${name}, лекция ${String(lecture)}: ${title}`,
    pdf: `pdf/${pdfFile(course, weekId)}`,
    route: `${course}/${weekId}`,
    searchTitle: title,
    source: `notes/${course}/${weekId}.md`,
  }));

/** Pages of one course, the course page first: dated from git, the course page from its pages. */
export const coursePages = (
  courseInfo: CourseInfo,
  { catalog, contents, dates }: CoursePagesContext,
): SitePage[] => {
  const { id: course, name, short, summary } = courseInfo;
  const coursePage: SitePage = {
    crumbs: [],
    description: `Конспекты лекций по курсу «${name}», ПИ ФКН ВШЭ 2026/27. ${summary}`,
    image: course,
    keywords: pageKeywords(name, short, "конспекты лекций", "ПИ ФКН ВШЭ"),
    name,
    pdf: undefined,
    route: course,
    source: undefined,
  };
  const inCourse: InCourse = { course, name, short };
  const children = [
    ...lecturePages(inCourse, catalog.lectures[course] ?? []),
    ...courseDocPages(inCourse, contents.get(course)?.docs ?? []),
    ...prepPages(inCourse, catalog.preps[course] ?? []),
  ].map((page) => withDates(dates, page));
  return [{ ...coursePage, created: oldest(children), modified: newest(children) }, ...children];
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
    keywords: [
      "локальные акты НИУ ВШЭ",
      "документы НИУ ВШЭ",
      "ПОПАТКУС",
      "ПУД",
      "стипендии",
      "академический отпуск",
    ],
    name: LEGAL_TITLE,
    pdf: undefined,
    route: LEGAL_SCOPE,
    source: undefined,
  };
  const children = catalog.legal.documents.map((doc) =>
    withDates(dates, {
      cover: { note: LEGAL_TITLE, title: doc.shortTitle },
      crumbs: [{ name: LEGAL_CRUMB, route: LEGAL_SCOPE }],
      description: `${doc.shortTitle}: ${doc.summary === "" ? doc.title : doc.summary}`,
      image: "site",
      keywords: pageKeywords(doc.shortTitle, ...doc.aliases.slice(0, 3), "НИУ ВШЭ"),
      name: doc.title,
      pdf: undefined,
      route: `${LEGAL_SCOPE}/${doc.slug}`,
      source: `${LEGAL_SCOPE}/${doc.slug}.md`,
    }),
  );
  return children.length === 0
    ? []
    : [{ ...hub, created: oldest(children), modified: newest(children) }, ...children];
};

/** One rename from the git log, newest first: the old path of a source and its new one. */
export type Hop = readonly [older: string, path: string];

/**
Walk backward in time to the file's first name. A rename into a path precedes the rename that
moved this file out of that path.
*/
const firstName = (hops: readonly Hop[], source: string): string => {
  let name = source;
  for (const [older, path] of hops) {
    if (path === name) {
      name = older;
    }
  }
  return name;
};

/**
The dates of the sources with the `created` of a renamed one moved back to the first commit of
its earliest name (`hops` is the rename history): without this the rename commit becomes the
publication date in the snippet and in the structured data.
*/
export const withOrigins = (
  dates: ReadonlyMap<string, SourceDates>,
  hops: readonly Hop[],
): Map<string, SourceDates> => {
  const dated = new Map(dates);
  for (const [source, known] of dates) {
    const first = dates.get(firstName(hops, source))?.created;
    if (first !== undefined && first !== known.created) {
      dated.set(source, { ...known, created: first });
    }
  }
  return dated;
};

/**
The route of the page built from a Markdown source: `notes/algebra/01_x.md` and `prep/algebra/kr1.md`
are `algebra/01_x` and `algebra/kr1`, `theory/algebra.md` and `program/algebra.md` are
`algebra/theory` and `algebra/program`, `legal/popatkus.md` is `legal/popatkus`.
*/
export const routeOfSource = (source: string): string => {
  const [folder, second, file] = source.split("/", 3);
  const stem = (file ?? second ?? "").replace(/\.md$/u, "");
  if (file !== undefined) {
    return `${second ?? ""}/${stem}`;
  }
  return folder === LEGAL_SCOPE ? `${LEGAL_SCOPE}/${stem}` : `${stem}/${folder ?? ""}`;
};

/**
Walk forward in time from the rename at `at` to find where the file moved after `path`.
*/
const lastHop = (hops: readonly Hop[], at: number, path: string): string => {
  let name = path;
  for (let newer = at - 1; newer >= 0; newer--) {
    const hop = hops[newer];
    if (hop?.[0] === name) {
      name = hop[1];
    }
  }
  return name;
};

/**
Pairs «old route, current route» for the sources that were renamed, so old links get a redirect
page. Every old path is followed from its newest rename to the page that exists now (`current`
maps a source to its route). An old name that is in use again and a rename whose target is gone
are left alone.
*/
export const movedRoutes = (
  hops: readonly Hop[],
  current: ReadonlyMap<string, string>,
): (readonly [oldRoute: string, route: string])[] => {
  const moved: (readonly [string, string])[] = [];
  const started = new Set<string>();
  for (const [at, [source, path]] of hops.entries()) {
    if (started.has(source) || current.has(source)) {
      continue;
    }
    started.add(source);
    const route = current.get(lastHop(hops, at, path));
    if (route !== undefined) {
      moved.push([routeOfSource(source), route]);
    }
  }
  return moved.toSorted(([a], [b]) => a.localeCompare(b));
};
