/**
Course-wide documents, one per course: `content/theory/<course>.md` of the build lives at `/<course>/theory`, its
data in `data/<course>/theory/`, its PDF is `pdf/<course>_theory.pdf`. The name is the crumb, the page title and
the search label. The syllabus of a course is not one of them: it is a page of `/programs/` (`pud.ts`).
*/
export const COURSE_DOCS = { theory: "Теория" } as const;

export type CourseDocId = keyof typeof COURSE_DOCS;

export const COURSE_DOC_ORDER = ["theory"] as const satisfies readonly CourseDocId[];

export const isCourseDoc = (doc: string): doc is CourseDocId => Object.hasOwn(COURSE_DOCS, doc);

/** Shared by the document page and the static fallback shell. */
export const courseDocTitle = (courseName: string, doc: CourseDocId): string =>
  `${courseName}: ${COURSE_DOCS[doc].toLowerCase()}`;

/** Meta description of the page shell, after the course name. */
export const COURSE_DOC_DESCRIPTIONS: Readonly<Record<CourseDocId, string>> = {
  theory: "определения и теоремы курса",
};
