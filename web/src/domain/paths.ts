const withHash = (path: string, hash: string | undefined): string =>
  hash === undefined ? path : `${path}#${hash}`;

/** The contests section lives under one fixed first segment; no course takes this id. */
export const CONTESTS_SEGMENT = "ejudge";

export const paths = {
  contests: (): string => `/${CONTESTS_SEGMENT}/`,
  course: (course: string): string => `/${course}/`,
  home: (): string => "/",
  lecture: (course: string, weekId: string, hash?: string): string =>
    withHash(`/${course}/${weekId}/`, hash),
  legal: (): string => "/legal/",
  legalDoc: (slug: string, hash?: string): string => withHash(`/legal/${slug}/`, hash),
  prep: (course: string, id: string, hash?: string): string => withHash(`/${course}/${id}/`, hash),
  program: (course: string, hash?: string): string => withHash(`/${course}/program/`, hash),
  theory: (course: string, hash?: string): string => withHash(`/${course}/theory/`, hash),
} as const;

/** File name of a document's PDF: `_` everywhere (`discrete_kr1_cheatsheet_1side.pdf`). */
export const pdfFile = (course: string, docId: string): string =>
  `${course}_${docId.replaceAll("-", "_")}.pdf`;

const segmentsOf = (pathname: string): string[] =>
  pathname.split("/").filter((part) => part !== "");

/** The Better Judge section: `/ejudge` and everything below it. */
export const isContestPath = (pathname: string): boolean =>
  segmentsOf(pathname)[0] === CONTESTS_SEGMENT;

/** The contest a section screen is about: `/ejudge/<contest>/…`; the catalog and the login have none. */
export const contestIdOf = (pathname: string): string | undefined => {
  const [, id] = segmentsOf(pathname);
  return id !== "login" && isContestPath(pathname) ? id : undefined;
};

/** Lecture, theory, program and prep pages read a document (TOC + text); the rest are lists. */
export const isDocumentPath = (pathname: string): boolean =>
  segmentsOf(pathname).length === 2 && !isContestPath(pathname);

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
