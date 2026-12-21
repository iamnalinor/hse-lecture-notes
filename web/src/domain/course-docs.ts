/**
Course-wide documents, one per course: `content/theory/<course>.md` and `content/program/<course>.md` of the build
live at `/<course>/theory` and `/<course>/program`, their data in `data/<course>/<id>/`, their PDF is
`pdf/<course>_<id>.pdf`. The name is the crumb, the page title and the search label.
*/
export const COURSE_DOCS = {
  program: "План учебной дисциплины",
  theory: "Теория",
} as const;

export type CourseDocId = keyof typeof COURSE_DOCS;

/** Theory first: the order of the shells, the llms.txt list and the offer line on covers. */
export const COURSE_DOC_ORDER = ["theory", "program"] as const satisfies readonly CourseDocId[];

export const isCourseDoc = (doc: string): doc is CourseDocId => Object.hasOwn(COURSE_DOCS, doc);

export const COURSE_DOC_BUTTONS: Readonly<Record<CourseDocId, string>> = {
  program: "ПУД",
  theory: "Теория",
};

/** Shared by the document page and the static fallback shell. */
export const courseDocTitle = (courseName: string, doc: CourseDocId): string =>
  doc === "program"
    ? `${COURSE_DOCS.program}: ${courseName.toLowerCase()}`
    : `${courseName}: ${COURSE_DOCS[doc].toLowerCase()}`;

/** Meta description of the page shell, after the course name. */
export const COURSE_DOC_DESCRIPTIONS: Readonly<Record<CourseDocId, string>> = {
  program: "формула оценки, контрольные и экзамены, темы курса",
  theory: "определения и теоремы курса",
};
