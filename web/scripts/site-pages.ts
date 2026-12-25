import type { CourseId, CourseInfo } from "../src/domain/courses.ts";
import type { Catalog, LectureEntry, PrepEntry } from "../src/domain/schemas.ts";
import type { LlmsSection, SitePage } from "../src/domain/seo.ts";

import {
  COURSE_DOC_DESCRIPTIONS,
  COURSE_DOCS,
  type CourseDocId,
  courseDocTitle,
} from "../src/domain/course-docs.ts";
import { LEGAL_CRUMB, LEGAL_DESCRIPTION, LEGAL_SCOPE, LEGAL_TITLE } from "../src/domain/legal.ts";
import { EXTRA_SCOPE, pdfFile } from "../src/domain/paths.ts";
import { isPrepId, prepDescription, prepGoal } from "../src/domain/preps.ts";
import { PUD_DESCRIPTION, PUD_SCOPE, PUD_TITLE, type PudIndexEntry } from "../src/domain/pud.ts";

export type CourseContents = {
  readonly docs: readonly CourseDocId[];
  readonly preps: readonly string[];
};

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
    keywords: pageKeywords(name, short, "теория", "определения и теоремы"),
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

const pudPage = (entry: PudIndexEntry): SitePage => ({
  cover: { note: PUD_TITLE, title: entry.title },
  crumbs: [{ name: PUD_TITLE, route: PUD_SCOPE }],
  description: [
    `${entry.title}: ${entry.hasGrading ? "как считается оценка, элементы контроля и их веса, содержание курса" : "кредиты, модули и преподаватели"}.`,
    entry.summary,
  ]
    .filter((part) => part !== undefined)
    .join(" "),
  image: "site",
  keywords: pageKeywords(
    `ПУД ${entry.title}`,
    entry.title,
    "план учебной дисциплины",
    "формула оценки",
    ...(entry.group === "nis" ? ["научно-исследовательский семинар", "НИС"] : []),
  ),
  name: `${entry.title}: план учебной дисциплины`,
  pdf: undefined,
  route: `${PUD_SCOPE}/${entry.id}`,
  source: `pud/${entry.id}.yaml`,
});

const calculatorPage = (entry: PudIndexEntry): SitePage => ({
  crumbs: [
    { name: PUD_TITLE, route: PUD_SCOPE },
    { name: entry.title, route: `${PUD_SCOPE}/${entry.id}` },
  ],
  description: `${entry.title}: посчитать итоговую оценку по оценкам за элементы контроля.`,
  image: "site",
  keywords: pageKeywords("калькулятор оценки", entry.title, "формула оценки", "ПИ ФКН"),
  name: `${entry.title}: калькулятор оценки`,
  pdf: undefined,
  route: `${PUD_SCOPE}/${entry.id}/calculator`,
  source: undefined,
});

/** Pages of the course syllabi section, the list first. */
export const pudPages = (
  pud: readonly PudIndexEntry[],
  dates: ReadonlyMap<string, SourceDates>,
): SitePage[] => {
  const children = pud.flatMap((entry) => [
    withDates(dates, pudPage(entry)),
    ...(entry.hasGrading ? [calculatorPage(entry)] : []),
  ]);
  return children.length === 0
    ? []
    : [
        {
          cover: { note: "1 курс ПИ ФКН", title: PUD_TITLE },
          crumbs: [],
          description: PUD_DESCRIPTION,
          image: "site",
          keywords: [
            "ПУД",
            "план учебной дисциплины",
            "формула оценки",
            "элементы контроля",
            "ПИ ФКН",
          ],
          name: PUD_TITLE,
          pdf: undefined,
          route: PUD_SCOPE,
          source: undefined,
          created: oldest(children),
          modified: newest(children),
        },
        ...children,
      ];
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

/** The syllabi and legal documents sections for `llms.txt`, empty ones dropped. */
export const documentSections = (
  catalog: Catalog,
  dates: ReadonlyMap<string, SourceDates>,
  pud: readonly PudIndexEntry[],
): LlmsSection[] =>
  [
    { pages: pudPages(pud, dates), title: PUD_TITLE },
    { pages: legalPages(catalog, dates), title: LEGAL_TITLE },
  ].filter((section) => section.pages.length > 0);

/** A note outside the course catalog (`extra/<course>/<docId>.md`), read from its `meta.json`. */
export type ExtraDoc = {
  readonly course: string;
  readonly courseName: string;
  readonly docId: string;
  readonly lecture: number;
  readonly title: string;
};

/** Pages of the notes outside the catalog: no hub, no course page, reachable by their own links. */
export const extraPages = (
  docs: readonly ExtraDoc[],
  dates: ReadonlyMap<string, SourceDates>,
): SitePage[] =>
  docs.map(({ course, courseName, docId, lecture, title }) =>
    withDates(dates, {
      cover: { note: courseName, title },
      crumbs: [],
      description: `${courseName}: ${title}`,
      image: "site",
      keywords: pageKeywords(courseName, title, `семинар ${String(lecture)}`),
      name: `${courseName}: ${title}`,
      pdf: undefined,
      route: `${EXTRA_SCOPE}/${course}/${docId}`,
      searchTitle: title,
      source: `${EXTRA_SCOPE}/${course}/${docId}.md`,
    }),
  );
