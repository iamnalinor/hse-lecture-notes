/**
GitHub Pages has no SPA fallback: an unknown path serves `404.html` with status 404. Two things make
deep links (`/algebra/04_sep23_determinant_properties/`) work properly:

- `404.html` is the app shell, so any path still boots the router;
- every known page also gets its own `<path>/index.html`: the prerendered reader served with 200 and
  with its own title, description, canonical URL and breadcrumbs (`src/domain/seo.ts`), so links,
  previews and search engines see a real page; lectures, theory, syllabi, prep and legal documents carry
  their rendered text and formulas for clients that do not run scripts.

The same list of pages becomes `sitemap.xml` and `llms.txt` (with `robots.txt` beside them), and every
page gets its Markdown at `<path>.md` and again at `<path>/index.md`, where agents look for it. Dates come from git: the first and the last commit of a page's
source (a shallow clone has no history, then the pages carry no dates rather than wrong ones).
*/
import { fileURLToPath } from "node:url";

import { COURSE_DOC_ORDER, type CourseDocId } from "../src/domain/course-docs.ts";
import { type CourseId, COURSES } from "../src/domain/courses.ts";
import { CatalogSchema } from "../src/domain/schemas.ts";
import {
  escapeHtml,
  fallbackBody,
  headTags,
  hubMarkdown,
  type LlmsSection,
  llmsTxt,
  markdownComment,
  markdownList,
  pageTitle,
  robotsTxt,
  SITE_DESCRIPTION,
  SITE_KEYWORDS,
  SITE_NAME,
  sitemapXml,
  type SitePage,
  snippet,
} from "../src/domain/seo.ts";
import { readExtraDocs, readPudIndex } from "./built-data.ts";
import { protectFragments, readProtectedShells } from "./content-security-policy.ts";
import { inlineEntryScript } from "./inline-entry.ts";
import { commonCovers, documentCovers } from "./og/common.ts";
import { renderCards } from "./og/render.ts";
import {
  type CourseContents,
  coursePages,
  documentSections,
  extraPages,
  newest,
  oldest,
  type SourceDates,
} from "./site-pages.ts";

const dist = new URL("../dist/", import.meta.url);
const repo = new URL("../../", import.meta.url);
const deployBase = process.env["PREVIEW_URL"];

const git = (...args: string[]): string =>
  Bun.spawnSync(["git", ...args], { cwd: fileURLToPath(repo) }).stdout.toString();

const CONTENT_DIRS = ["notes", "theory", "prep", "pud", "legal", "extra"];

const changedSource = (change: string) => {
  const [status = "", from = "", to = from] = change.split("\t", 3);
  const file = to.replace(/^content\//u, "");
  // Old and new paths together let git pair the move into content/ as a rename; it is not an edit.
  return status === "D" || (file === from && status.startsWith("R")) ? undefined : file;
};
/** First and last commit date of every source, from one `git log` over the content folders. */
const gitDates = (): Map<string, SourceDates> => {
  const dates = new Map<string, SourceDates>();
  if (git("rev-parse", "--is-shallow-repository").trim() !== "false") {
    console.warn("git history is shallow or missing: pages get no dates");
    return dates;
  }
  const log = git(
    "log",
    "--format=%x00%cI",
    "--name-status",
    "--",
    ...CONTENT_DIRS.flatMap((dir) => [`content/${dir}`, dir]),
  );
  // Newest commit first: the first date seen is the last change, the last one seen is the creation.
  for (const commit of log.split("\0").slice(1)) {
    const [date = "", ...changes] = commit.split("\n").filter((line) => line !== "");
    const files = changes
      .map((change) => changedSource(change))
      .filter((file) => file !== undefined);
    for (const file of files) {
      dates.set(file, { created: date, modified: dates.get(file)?.modified ?? date });
    }
  }
  return dates;
};
const sourceDates = gitDates();

const TITLE = /<title>.*?<\/title>/u;
const DESCRIPTION = /(<meta name="description" content=")[^"]*(")/u;
const OG_DESCRIPTION = /(<meta property="og:description" content=")[^"]*(")/u;
const OG_TITLE = /(<meta property="og:title" content=")[^"]*(")/u;
const EMPTY_ROOT = '<div id="root"></div>';
const ROOT = '<div id="root">';

/** Replaces the part of the shell that the pattern finds; a missing tag fails the build. */
const replaceIn = (
  html: string,
  pattern: RegExp | string,
  replace: (open: string, close: string) => string,
): string => {
  if (typeof pattern === "string" ? !html.includes(pattern) : !pattern.test(html)) {
    throw new Error(`index.html has no ${String(pattern)}: the page copies would lose it`);
  }
  return html.replace(pattern, (_all, open: string, close: string) => replace(open, close));
};

type RenderExtras = {
  readonly children?: readonly SitePage[];
  readonly neighbours?: undefined | { readonly next?: SitePage; readonly previous?: SitePage };
};

const rendererFile = new URL("../.cache/ssr/render-page.js", import.meta.url);
const { contestEntry, entryTemplates, renderPage } = (await import(rendererFile.href)) as {
  readonly contestEntry: string;
  readonly entryTemplates: string;
  readonly renderPage: (route: string) => Promise<string>;
};

const [anchorScript, contestEntryScript, resourceDiagnostic] = await Promise.all([
  inlineEntryScript("entry-anchor"),
  inlineEntryScript("contest-entry"),
  inlineEntryScript("entry-resource-diagnostic"),
]);
const entryMarkup = anchorScript + entryTemplates;
const { shell, contestShell } = await readProtectedShells(dist, {
  anchorScript,
  contestEntryScript,
  resourceDiagnostic,
});

const render = async (
  page: SitePage,
  { children = [], neighbours }: RenderExtras = {},
): Promise<string> => {
  const markup = hasCatalog ? await renderPage(page.route) : undefined;
  const prerenderRoute =
    markup === undefined ? "" : ` data-prerender-route="${escapeHtml(page.route)}"`;
  const [title, text] = [escapeHtml(page.name), escapeHtml(snippet(page.description))];
  const isHome = page.route === "";
  // A lecture's tab and search result carry the topic alone (`searchTitle`); its name keeps the course.
  const fullTitle = escapeHtml(pageTitle(isHome ? undefined : (page.searchTitle ?? page.name)));
  const steps: [RegExp | string, (open: string, close: string) => string][] = [
    ['<html lang="ru">', () => `<html lang="ru"${prerenderRoute}>`],
    ['<template id="entry-panels"></template>', () => (markup === undefined ? "" : entryMarkup)],
    ["<head>", () => `<head>\n    ${markdownComment(page.route, deployBase)}`],
    [TITLE, () => `<title>${fullTitle}</title>`],
    [DESCRIPTION, (open, close) => `${open}${text}${close}`],
    [OG_DESCRIPTION, (open, close) => `${open}${text}${close}`],
    [OG_TITLE, (open, close) => `${open}${isHome ? SITE_NAME : title}${close}`],
    ["</head>", () => `  ${headTags(page, deployBase)}\n  </head>`],
    [
      EMPTY_ROOT,
      () =>
        markup === undefined
          ? `${ROOT}${fallbackBody(page, { base: deployBase, children, neighbours })}</div>`
          : `<div id="root" data-route="${escapeHtml(page.route)}">${markup}</div>${fallbackBody(page, { base: deployBase, children, neighbours, linksOnly: true })}`,
    ],
  ];
  let html = shell;
  for (const [pattern, replace] of steps) {
    html = replaceIn(html, pattern, replace);
  }
  return html;
};

const isPresent = async (path: string): Promise<boolean> =>
  await Bun.file(new URL(path, dist)).exists();

const home: SitePage = {
  crumbs: [],
  description: SITE_DESCRIPTION,
  image: "site",
  keywords: SITE_KEYWORDS,
  name: SITE_NAME,
  pdf: undefined,
  route: "",
  source: undefined,
};

const writePageSeo = async (pages: readonly SitePage[]): Promise<number> => {
  const entries = pages.map(
    ({ created, keywords, modified, route }) => [route, { created, keywords, modified }] as const,
  );
  const index = Object.fromEntries(entries);
  return await Bun.write(new URL("data/page-seo.json", dist), JSON.stringify(index));
};

/** Any unknown path (a stale link, a renamed lecture): noindex, its own title, no canonical to home. */
const notFound: SitePage = {
  ...home,
  description: "Такой страницы нет. Список всех страниц — в llms.txt.",
  name: "Страница не найдена",
};
const renderNotFound = (): string => {
  const [title, text] = [escapeHtml(notFound.name), escapeHtml(snippet(notFound.description))];
  const steps: [RegExp | string, (open: string, close: string) => string][] = [
    [TITLE, () => `<title>${pageTitle(title)}</title>`],
    [DESCRIPTION, (open, close) => `${open}${text}${close}`],
    [OG_DESCRIPTION, (open, close) => `${open}${text}${close}`],
    [OG_TITLE, (open, close) => `${open}${title}${close}`],
    ["</head>", () => '    <meta name="robots" content="noindex" />\n  </head>'],
    [ROOT, () => `${ROOT}${fallbackBody(notFound, { isNotFound: true })}`],
  ];
  let html = shell;
  for (const [pattern, replace] of steps) {
    html = replaceIn(html, pattern, replace);
  }
  return html;
};
// The service worker serves shell.html for eJudge navigations, including reloads.
// The same shell selects the catalog markup only on /ejudge/.
const judgeShell = replaceIn(
  replaceIn(contestShell, "</head>", () => `${contestEntryScript}\n  </head>`),
  EMPTY_ROOT,
  () => `${ROOT}${contestEntry}</div>`,
);
await Promise.all([
  Bun.write(new URL("404.html", dist), renderNotFound()),
  Bun.write(new URL("shell.html", dist), judgeShell),
  Bun.write(new URL("ejudge/index.html", dist), judgeShell),
  Bun.write(new URL("ejudge/login/index.html", dist), shell),
]);

await protectFragments(dist);
const catalogFile = Bun.file(new URL("data/courses.json", dist));
const hasCatalog = await catalogFile.exists();
if (!hasCatalog) {
  // CI checks of web/ build without notes data; Pages always has it (and its smoke test checks a copy).
  const html = await render(home);
  await Promise.all([Bun.write(new URL("index.html", dist), html), writePageSeo([home])]);
  console.log("dist/404.html written; no data/courses.json, page shells skipped");
  process.exit(0);
}
const catalog = CatalogSchema.parse(await catalogFile.json());

/** Documents a course has; a copy of a missing one would be a 200 for nothing. */
const presentDocs = async (course: CourseId): Promise<CourseDocId[]> => {
  const docs: CourseDocId[] = [];
  for (const doc of COURSE_DOC_ORDER) {
    if (await isPresent(`data/${course}/${doc}/meta.json`)) {
      docs.push(doc);
    }
  }
  return docs;
};

const contents = new Map<CourseId, CourseContents>(
  await Promise.all(
    COURSES.map(
      async ({ id }): Promise<[CourseId, CourseContents]> => [
        id,
        { docs: await presentDocs(id), preps: (catalog.preps[id] ?? []).map((prep) => prep.id) },
      ],
    ),
  ),
);

const lectureNeighbours = (
  lectures: readonly SitePage[],
  at: number,
): RenderExtras["neighbours"] => ({
  ...(at > 0 && { previous: lectures[at - 1] }),
  ...(at < lectures.length - 1 && { next: lectures[at + 1] }),
});

/** A page as Markdown: its source with front matter, or the list of the pages under it, or both. */
const markdownOf = async (page: SitePage, children: readonly SitePage[]): Promise<string> => {
  if (page.source?.startsWith("pud/") === true) {
    // A syllabus is written as data: the build has made its Markdown.
    return await Bun.file(new URL(`data/${page.source.replace(/yaml$/u, "md")}`, dist)).text();
  }
  if (page.source !== undefined) {
    const source = await Bun.file(new URL(`content/${page.source}`, repo)).text();
    return children.length === 0
      ? source
      : `${source.trimEnd()}\n\n## Страницы раздела\n\n${markdownList(children, deployBase)}\n`;
  }
  return hubMarkdown(page, children, deployBase);
};

/** The shell of a page and its Markdown, at both addresses a client may guess. */
const writePage = async (page: SitePage, html: string, markdown: string): Promise<void> => {
  await Promise.all([
    Bun.write(new URL(`${page.route}/index.html`, dist), html),
    Bun.write(new URL(`${page.route}.md`, dist), markdown),
    Bun.write(new URL(`${page.route}/index.md`, dist), markdown),
  ]);
};

const extra = extraPages(await readExtraDocs(dist), sourceDates);
const sections: LlmsSection[] = [
  ...COURSES.map((course) => ({
    pages: coursePages(course, { catalog, contents, dates: sourceDates }),
    title: course.name,
  })),
  ...documentSections(catalog, sourceDates, await readPudIndex(dist)),
];
const pages = [...sections.flatMap((section) => section.pages), ...extra];
await renderCards([...commonCovers(dist), ...documentCovers(pages, dist)]);
const site: SitePage = { ...home, created: oldest(pages), modified: newest(pages) };
const llms = llmsTxt(home.description, [
  ...sections,
  ...(extra.length > 0 ? [{ pages: extra, title: "Другие конспекты" }] : []),
]);
await Promise.all([
  (async () => {
    // The home page lists the course pages and legal section. Each hub lists its documents.
    const courses = sections
      .map((section) => section.pages[0])
      .filter((page) => page !== undefined);
    await Bun.write(new URL("index.html", dist), await render(site, { children: courses }));
  })(),
  Bun.write(new URL("index.md", dist), llms),
  // The course page comes first in its section and lists the Markdown of the rest; the calculator, of its courses.
  ...sections.map(async (section) => {
    const [coursePage, ...children] = section.pages;
    const lectures = children.filter((page) => page.source?.startsWith("notes/") === true);
    for (const page of section.pages) {
      const at = lectures.indexOf(page);
      const under =
        page === coursePage
          ? children
          : children.filter((child) => child.crumbs.at(-1)?.route === page.route);
      const neighbours = at === -1 ? {} : lectureNeighbours(lectures, at);
      const html = await render(page, { children: under, neighbours });
      await writePage(page, html, await markdownOf(page, under));
    }
  }),
  ...extra.map(async (page) => {
    await writePage(page, await render(page), await markdownOf(page, []));
  }),
  Bun.write(new URL("sitemap.xml", dist), sitemapXml([site, ...pages])),
  Bun.write(new URL("robots.txt", dist), robotsTxt()),
  Bun.write(new URL("llms.txt", dist), llms),
  writePageSeo([site, ...pages]),
]);
console.log(
  `dist/404.html, ${String(pages.length)} page shells with .md, sitemap.xml, robots.txt and llms.txt written`,
);
