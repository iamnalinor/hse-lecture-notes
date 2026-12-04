import type { CourseId, CourseInfo } from "../src/domain/courses.ts";
import type { Catalog } from "../src/domain/schemas.ts";
import type { SitePage } from "../src/domain/seo.ts";
import type { CourseContents } from "./og/common.ts";

import { COURSE_DOC_DESCRIPTIONS, COURSE_DOCS, courseDocTitle } from "../src/domain/course-docs.ts";
import { LEGAL_CRUMB, LEGAL_DESCRIPTION, LEGAL_SCOPE, LEGAL_TITLE } from "../src/domain/legal.ts";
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

/**
Phrases for the `keywords` meta tag (Yandex alone reads it): the given ones without repeats, at
most six.
*/
export const pageKeywords = (...phrases: readonly (string | undefined)[]): string[] => {
  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const phrase of phrases) {
    const key = phrase?.toLowerCase();
    if (phrase === undefined || phrase === "" || key === undefined || seen.has(key)) {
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

/** Pages of one course, the course page first. */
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
  const inCourse = { crumbs: [{ name, route: course }], image: course };
  // The document's name is the same in every course, so the course name is the cover's title.
  const docs = (contents.get(course)?.docs ?? []).map((doc) => ({
    ...inCourse,
    cover: { note: COURSE_DOCS[doc], title: name },
    description: `${name}: ${COURSE_DOC_DESCRIPTIONS[doc]}`,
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
  const preps = (catalog.preps[course] ?? []).map(({ id, quizNumber, title }) => ({
    ...inCourse,
    cover: { note: name, title: isPrepId(id) && !id.startsWith("quiz_") ? prepGoal(id) : title },
    description: `${name}: ${prepDescription(id)}`,
    keywords: pageKeywords(name, short, lowerFirst(prepGoal(id, quizNumber)), "задачи"),
    name: title,
    pdf: `pdf/${pdfFile(course, id)}`,
    route: `${course}/${id}`,
    source: `prep/${course}/${id}.md`,
  }));
  const lectures = (catalog.lectures[course] ?? []).map(({ lecture, title, weekId }) => ({
    ...inCourse,
    cover: { note: `${name} · Лекция ${String(lecture)}`, title },
    description: `Конспект лекции ${String(lecture)} по курсу «${name}» (ПИ ФКН ВШЭ): ${title}`,
    keywords: pageKeywords(short, `лекция ${String(lecture)}`, keyPhrase(title), name),
    name: `${name}, лекция ${String(lecture)}: ${title}`,
    pdf: `pdf/${pdfFile(course, weekId)}`,
    route: `${course}/${weekId}`,
    searchTitle: title,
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
  return children.length === 0 ? [] : [{ ...hub, modified: newest(children) }, ...children];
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

/** The end of a chain of renames: the last path that is renamed no further (a cycle stops it too). */
const lastHop = (hops: ReadonlyMap<string, string>, source: string): string => {
  let target = source;
  const seen = new Set([source]);
  for (
    let next = hops.get(target);
    next !== undefined && !seen.has(next);
    next = hops.get(target)
  ) {
    target = next;
    seen.add(next);
  }
  return target;
};

/**
Pairs «old route, current route» for the sources that were renamed, so old links get a redirect
page. `hops` maps every old path of one rename to its new path; a chain of renames is followed to
the page that exists now (`current` maps a source to its route). An old name that is in use again
and a rename whose target is gone are left alone.
*/
export const movedRoutes = (
  hops: ReadonlyMap<string, string>,
  current: ReadonlyMap<string, string>,
): (readonly [oldRoute: string, route: string])[] => {
  const moved: (readonly [string, string])[] = [];
  for (const source of hops.keys()) {
    if (current.has(source)) {
      continue;
    }
    const route = current.get(lastHop(hops, source));
    if (route !== undefined) {
      moved.push([routeOfSource(source), route]);
    }
  }
  return moved.toSorted(([a], [b]) => a.localeCompare(b));
};
