const withHash = (path: string, hash: string | undefined): string =>
  hash === undefined ? path : `${path}#${hash}`;

/** The Better Judge section: contests live under this segment (`/ejudge/…`), and the header changes with it. */
export const CONTESTS_SEGMENT = "ejudge";

/** Notes outside the course catalog live under this segment (`/extra/<course>/<docId>/`) and are not listed anywhere. */
export const EXTRA_SCOPE = "extra";

/** Marks of a student and the calculator. */
export const GRADES_SCOPE = "grades";

export const paths = {
  /** Without a course it offers to choose one. */
  calculator: (pudId?: string): string =>
    pudId === undefined ? `/${GRADES_SCOPE}/calculator/` : `/${GRADES_SCOPE}/calculator/${pudId}/`,
  contests: (): string => `/${CONTESTS_SEGMENT}/`,
  course: (course: string): string => `/${course}/`,
  grades: (): string => `/${GRADES_SCOPE}/`,
  home: (): string => "/",
  lecture: (course: string, weekId: string, hash?: string): string =>
    withHash(`/${course}/${weekId}/`, hash),
  legal: (): string => "/legal/",
  legalDoc: (slug: string, hash?: string): string => withHash(`/legal/${slug}/`, hash),
  pud: (id: string, hash?: string): string => withHash(`/programs/${id}/`, hash),
  pudList: (hash?: string): string => withHash("/programs/", hash),
  prep: (course: string, id: string, hash?: string): string => withHash(`/${course}/${id}/`, hash),
  theory: (course: string, hash?: string): string => withHash(`/${course}/theory/`, hash),
} as const;

/** File name of a document's PDF: `_` everywhere (`discrete_kr1_cheatsheet_1side.pdf`). */
export const pdfFile = (course: string, docId: string): string =>
  `${course}_${docId.replaceAll("-", "_")}.pdf`;

/**
The path (as the router sees it, without the base) is the section or inside it. `section` ends with a slash, the
path may come without one.
*/
export const isInSection = (section: string, pathname: string): boolean =>
  `${pathname}/`.startsWith(section);

export const isContestsPath = (pathname: string): boolean =>
  isInSection(paths.contests(), pathname);

/** The calculator of one course: `/grades/calculator/<id>/`. */
export const isCourseCalculatorPath = (pathname: string): boolean => {
  const parts = pathname.split("/").filter((part) => part !== "");
  return parts.length === 3 && parts[0] === GRADES_SCOPE && parts[1] === "calculator";
};

/** Lecture, theory, syllabus, prep and extra note pages read a document; the rest are lists. */
export const isDocumentPath = (pathname: string): boolean => {
  const parts = pathname.split("/").filter((part) => part !== "");
  return parts[0] !== GRADES_SCOPE && parts.length === (parts[0] === EXTRA_SCOPE ? 3 : 2);
};

/** The number of a note outside the catalog: the only one so far is a seminar. */
export const extraDocLabel = (lecture: number): string => `Семинар ${String(lecture)}`;

const trimSlashes = (pathname: string): string =>
  pathname
    .split("/")
    .filter((part) => part !== "")
    .join("/");

/** Another page, not an anchor or a trailing slash on the same one. */
export const isOtherPage = (from: string, to: string): boolean =>
  trimSlashes(from) !== trimSlashes(to);

/**
The Markdown of the page the reader is on, which the build writes next to its shell (`<route>.md`,
the home page as `index.md`). It points at the current origin and base, not at the production
`SITE_URL`: a PR preview or a fork deploy serves its own copies.
*/
export const currentMarkdownUrl = (origin: string, base: string, pathname: string): string => {
  const route = trimSlashes(pathname);
  const prefix = trimSlashes(base);
  const file = route === "" ? "index.md" : `${route}.md`;
  return [origin, ...(prefix === "" ? [] : [prefix]), file].join("/");
};
