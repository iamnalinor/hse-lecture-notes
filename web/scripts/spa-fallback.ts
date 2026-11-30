/**
GitHub Pages has no SPA fallback: an unknown path serves `404.html` with status 404. Two things make
deep links (`/algebra/04_sep23_determinant_properties/`) work properly:

- `404.html` is the app shell, so any path still boots the router;
- every known page also gets its own `<path>/index.html`: the same shell, but served with 200 and
  with its own title, description, canonical URL and breadcrumbs (`src/domain/seo.ts`), so links,
  previews and search engines see a real page; a lecture, the theory, the program and a prep carry
  their whole text (`fragment.html`) for clients that do not run scripts.

The same list of pages becomes `sitemap.xml` and `llms.txt` (with `robots.txt` beside them), and every
page gets its Markdown at `<path>.md`. Dates come from git: the first and the last commit of a page's
source (a shallow clone has no history, then the pages carry no dates rather than wrong ones).
*/
import {
  COURSE_DOC_DESCRIPTIONS,
  COURSE_DOC_ORDER,
  COURSE_DOCS,
  type CourseDocId,
  courseDocTitle,
} from "../src/domain/course-docs.ts";
import { type CourseId, type CourseInfo, COURSES, findCourse } from "../src/domain/courses.ts";
import { pdfFile } from "../src/domain/paths.ts";
import { isPrepId, prepDescription, prepGoal } from "../src/domain/preps.ts";
import { CatalogSchema } from "../src/domain/schemas.ts";
import {
  escapeHtml,
  fallbackArticle,
  fallbackBody,
  headTags,
  type LlmsSection,
  llmsTxt,
  markdownUrl,
  pageOgImagePath,
  pageUrl,
  robotsTxt,
  SITE_DESCRIPTION,
  SITE_NAME,
  sitemapXml,
  type SitePage,
  snippet,
} from "../src/domain/seo.ts";
import { commonCovers, type CourseContents } from "./og/common.ts";
import { renderCards } from "./og/render.ts";

const dist = new URL("../dist/", import.meta.url);
const repo = new URL("../../", import.meta.url);
const imageBase = process.env["PREVIEW_URL"];

const git = (...args: string[]): string =>
  Bun.spawnSync(["git", ...args], { cwd: repo.pathname }).stdout.toString();

type SourceDates = { readonly created: string; readonly modified: string };

/** First and last commit date of every Markdown source, from one `git log` over the content folders. */
const gitDates = (): Map<string, SourceDates> => {
  const dates = new Map<string, SourceDates>();
  if (git("rev-parse", "--is-shallow-repository").trim() !== "false") {
    console.warn("git history is shallow or missing: pages get no dates");
    return dates;
  }
  const log = git(
    "log",
    "--format=%x00%cI",
    "--name-only",
    "--",
    "notes",
    "theory",
    "prep",
    "program",
  );
  // Newest commit first: the first date seen is the last change, the last one seen is the creation.
  for (const commit of log.split("\0").slice(1)) {
    const [date = "", ...files] = commit.split("\n").filter((line) => line !== "");
    for (const file of files) {
      const known = dates.get(file);
      dates.set(file, { created: date, modified: known?.modified ?? date });
    }
  }
  return dates;
};
const sourceDates = gitDates();
const withDates = (page: SitePage): SitePage => {
  const known = page.source === undefined ? undefined : sourceDates.get(page.source);
  return known === undefined ? page : { ...page, ...known };
};
const newest = (pages: readonly SitePage[]): string | undefined =>
  pages
    .map((page) => page.modified)
    .filter((date) => date !== undefined)
    .toSorted((a, b) => Date.parse(b) - Date.parse(a))[0];

const shell = await Bun.file(new URL("index.html", dist)).text();

const TITLE = /<title>.*?<\/title>/u;
const DESCRIPTION = /(<meta name="description" content=")[^"]*(")/u;
const OG_DESCRIPTION = /(<meta property="og:description" content=")[^"]*(")/u;
const OG_TITLE = /(<meta property="og:title" content=")[^"]*(")/u;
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

/** The text of a lecture, the theory, the program or a prep: `data/<route>/fragment.html`, if built. */
const articleOf = async (page: SitePage): Promise<string | undefined> => {
  if (page.source === undefined) {
    return undefined;
  }
  const fragment = Bun.file(new URL(`data/${page.route}/fragment.html`, dist));
  if (!(await fragment.exists())) {
    // A page with a source but no text: the data pull is broken, the copy still has its links.
    console.warn(`dist/data/${page.route}/fragment.html is missing: its page copy has no text`);
    return undefined;
  }
  return fallbackArticle(await fragment.text(), page.route);
};

type RenderExtras = {
  readonly children?: readonly SitePage[];
  readonly neighbours?: undefined | { readonly next?: SitePage; readonly previous?: SitePage };
};

const render = async (
  page: SitePage,
  { children = [], neighbours }: RenderExtras = {},
): Promise<string> => {
  const article = await articleOf(page);
  const [title, text] = [escapeHtml(page.name), escapeHtml(snippet(page.description))];
  const isHome = page.route === "";
  const fullTitle = isHome ? SITE_NAME : `${title} — ${SITE_NAME}`;
  const steps: [RegExp | string, (open: string, close: string) => string][] = [
    [TITLE, () => `<title>${fullTitle}</title>`],
    [DESCRIPTION, (open, close) => `${open}${text}${close}`],
    [OG_DESCRIPTION, (open, close) => `${open}${text}${close}`],
    [OG_TITLE, (open, close) => `${open}${isHome ? SITE_NAME : title}${close}`],
    ["</head>", () => `  ${headTags(page, imageBase)}\n  </head>`],
    [ROOT, () => `${ROOT}${fallbackBody(page, { article, children, neighbours })}`],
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
  name: SITE_NAME,
  pdf: undefined,
  route: "",
  source: undefined,
};

/** Any unknown path (a stale link, a renamed lecture): no canonical or breadcrumbs, only where the text lies. */
const notFound: SitePage = {
  ...home,
  description:
    "Такой страницы нет: возможно, лекцию переименовали. Список всех страниц — в llms.txt.",
  name: "Страница не найдена",
};
await Bun.write(
  new URL("404.html", dist),
  replaceIn(shell, ROOT, () => `${ROOT}${fallbackBody(notFound, { isNotFound: true })}`),
);

const catalogFile = Bun.file(new URL("data/courses.json", dist));
if (!(await catalogFile.exists())) {
  // CI checks of web/ build without notes data; Pages always has it (and its smoke test checks a copy).
  await Bun.write(new URL("index.html", dist), await render(home));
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

/** Pages of one course, the course page first. */
const coursePages = ({ id: course, name, summary }: CourseInfo): SitePage[] => {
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
    cover: { note: name, title: isPrepId(id) && !id.startsWith("quiz-") ? prepGoal(id) : title },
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
  const children = [...lectures, ...docs, ...preps].map((page) => withDates(page));
  return [{ ...coursePage, modified: newest(children) }, ...children];
};

const lectureNeighbours = (
  lectures: readonly SitePage[],
  at: number,
): RenderExtras["neighbours"] => ({
  ...(at > 0 && { previous: lectures[at - 1] }),
  ...(at < lectures.length - 1 && { next: lectures[at + 1] }),
});

/** A page as Markdown: its source with front matter, or for a course page the list of its pages. */
const markdownOf = async (page: SitePage, children: readonly SitePage[]): Promise<string> => {
  if (page.source !== undefined) {
    return await Bun.file(new URL(page.source, repo)).text();
  }
  return [
    `# ${page.name}`,
    "",
    `> ${page.description}`,
    "",
    `Страница: ${pageUrl(page.route)}`,
    "",
    ...children.map(
      (child) => `- [${child.name}](${markdownUrl(child.route)}): ${child.description}`,
    ),
    "",
  ].join("\n");
};

const sections: LlmsSection[] = COURSES.map((course) => ({
  pages: coursePages(course),
  title: course.name,
}));
const pages = sections.flatMap((section) => section.pages);
await renderCards([
  ...commonCovers(contents, dist),
  ...pages
    .map((page) =>
      page.cover === undefined
        ? undefined
        : {
            card: {
              ...page.cover,
              isDocument: true,
              symbol: findCourse(page.image)?.symbol,
              titleSize: 80,
            },
            output: new URL(pageOgImagePath(page), dist),
          },
    )
    .filter((image) => image !== undefined),
]);
const site: SitePage = { ...home, modified: newest(pages) };
const llms = llmsTxt(home.description, sections);
await Promise.all([
  (async () => {
    // The home page lists the course pages, as a course page lists its lectures.
    const courses = sections
      .map((section) => section.pages[0])
      .filter((page) => page !== undefined);
    await Bun.write(new URL("index.html", dist), await render(site, { children: courses }));
  })(),
  Bun.write(new URL("index.md", dist), llms),
  // The course page comes first in its section and lists the Markdown of the rest.
  ...sections.flatMap((section) => {
    const [coursePage, ...children] = section.pages;
    const lectures = children.filter((page) => page.source?.startsWith("notes/") === true);
    return section.pages.map(async (page) => {
      const at = lectures.indexOf(page);
      const html = await render(
        page,
        page === coursePage
          ? { children }
          : { neighbours: at === -1 ? {} : lectureNeighbours(lectures, at) },
      );
      await Bun.write(new URL(`${page.route}/index.html`, dist), html);
      await Bun.write(
        new URL(`${page.route}.md`, dist),
        await markdownOf(page, page === coursePage ? children : []),
      );
    });
  }),
  Bun.write(new URL("sitemap.xml", dist), sitemapXml([site, ...pages])),
  Bun.write(new URL("robots.txt", dist), robotsTxt()),
  Bun.write(new URL("llms.txt", dist), llms),
]);
console.log(
  `dist/404.html, ${String(pages.length)} page shells with .md, sitemap.xml, robots.txt and llms.txt written`,
);
