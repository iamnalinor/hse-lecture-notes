/**
What search engines and LLMs read without running the app. `scripts/spa-fallback.ts` puts these tags
into the shell of every page and writes `sitemap.xml`, `robots.txt` and `llms.txt` next to them.
The page copies carry the text of the page; the Markdown sources in the public repository are
the most exact form of it.
*/
import { ACADEMIC_YEAR, type CourseId, findCourse } from "./courses.ts";
import { markdownHints, SITE_CONTENTS } from "./markdown-hints.ts";
import { GRADES_SCOPE } from "./paths.ts";

export const SITE_NAME = "Конспекты ПИ ФКН";
export const pageTitle = (title?: string, site = SITE_NAME): string =>
  title === undefined ? site : `${title} · ${site}`;

/** The same text is in `index.html`: the shell of the home page. */
export const SITE_DESCRIPTION = `Конспекты лекций ПИ ФКН ВШЭ ${ACADEMIC_YEAR} по алгебре, матанализу, дискретной математике, АиАЯ и C++: теория, подготовка к КР и коллоквиумам, PDF.`;
/** Bing and Yandex cut a snippet past this length; longer descriptions are trimmed at a word. */
export const DESCRIPTION_MAX = 160;
/** Phrases of the home page for the `keywords` meta tag (Yandex may match a page by them): the courses of the description. */
export const SITE_KEYWORDS = [
  "конспекты лекций",
  "ПИ ФКН ВШЭ",
  "алгебра",
  "матанализ",
  "дискретная математика",
  "АиАЯ",
  "C++",
] as const;
/**
The address search engines keep: always the production domain, also in PR previews (they must not
compete with the site) and on a `<owner>.github.io/<repo>` deploy.
*/
export const SITE_URL = "https://hse.nalinor.dev/";
export const REPO_URL = "https://github.com/iamnalinor/hse-lecture-notes";
const LLMS_URL = `${SITE_URL}llms.txt`;
/** `index.html` hides this class once its inline script has run: see `fallbackBody`. */
export const FALLBACK_CLASS = "static-fallback";

export type OgImageId = "site" | CourseId;
export const OG_IMAGE_SIZE = { height: 630, width: 1200 } as const;
export const ogImagePath = (id: OgImageId): string => `og/${id}.png`;

const ogImageAlt = (id: OgImageId): string => {
  const course = id === "site" ? undefined : findCourse(id);
  return course === undefined ? SITE_NAME : `${course.name}: конспекты лекций ПИ ФКН`;
};

export type Crumb = {
  readonly name: string;
  /** `algebra`; "" is the home page. */
  readonly route: string;
};

export type SitePage = Crumb & {
  readonly cover?: { readonly note: string; readonly title: string };
  /** Crumbs between the home page and this one: the course of a lecture. */
  readonly crumbs: readonly Crumb[];
  readonly description: string;
  readonly image: OgImageId;
  /** `pdf/algebra_theory.pdf`. */
  readonly pdf: string | undefined;
  /** Path of the source under `content/`: `notes/algebra/01_sep03_matrices.md`, `pud/algebra.yaml`. */
  readonly source: string | undefined;
  /**
  What goes into `<title>`: by default `name`. A lecture's `name` carries the course and the
  number («Алгебра, лекция 1: …») for headings, crumbs and links; the tab and the search result
  show the topic alone.
  */
  readonly searchTitle?: string | undefined;
  /** Three to six phrases for the `keywords` meta tag; none, when the page has none. */
  readonly keywords?: readonly string[] | undefined;
  /** ISO date of the first commit of the source (git), if known. */
  readonly created?: string | undefined;
  /** ISO date of the last commit of the source; for a course page, of its newest page. */
  readonly modified?: string | undefined;
};

export const pageOgImagePath = (page: SitePage): string =>
  page.cover === undefined ? ogImagePath(page.image) : `og/${page.route}.png`;

/** A description that fits a search snippet: cut at the last word before the limit, with an ellipsis. */
export const snippet = (text: string): string => {
  if (text.length <= DESCRIPTION_MAX) {
    return text;
  }
  const cut = text.slice(0, DESCRIPTION_MAX - 1);
  const space = cut.lastIndexOf(" ");
  const words = space > 0 ? cut.slice(0, space) : cut;
  return `${words.trimEnd().replace(/[,.:;—-]$/u, "")}…`;
};

/**
The Markdown of a page on the site itself: the page address with `.md` (`/algebra/theory.md`), the
home page as `/index.md`. The build also writes a copy at `<route>/index.md`; links use this address. Agents get it with one request, without GitHub or scripts. A PR preview passes its
own address as `base`: production has neither its new pages nor its edits.
*/
export const markdownUrl = (route: string, base = SITE_URL): string =>
  `${base}${route === "" ? "index" : route}.md`;

export const escapeHtml = (text: string): string =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

/** The pages of a section for its own Markdown. */
export const markdownList = (pages: readonly SitePage[], base = SITE_URL): string =>
  pages
    .map((page) => `- [${page.name}](${markdownUrl(page.route, base)}): ${page.description}`)
    .join("\n");

/** `markdownHints` for readers of raw HTML: they may stop long before the body. */
export const markdownComment = (route: string, base = SITE_URL): string => {
  const { about, links } = markdownHints(route);
  const lines = links.map((link) => `${link.label}: ${markdownUrl(link.route, base)}`);
  return `<!-- ${[...(about === undefined ? [] : [about]), ...lines].join("\n    ")} -->`;
};

/** Directory URL with a slash: Pages redirects `/algebra/theory` to `/algebra/theory/` anyway. */
export const pageUrl = (route: string): string =>
  route === "" ? SITE_URL : `${SITE_URL}${route}/`;

/** A page without a text of its own: what it is and the pages under it. */
export const hubMarkdown = (
  page: SitePage,
  children: readonly SitePage[],
  base = SITE_URL,
): string =>
  [
    `# ${page.name}`,
    "",
    `> ${page.description}`,
    "",
    `Страница: ${pageUrl(page.route)}`,
    "",
    markdownList(children, base),
    "",
  ].join("\n");

/** `/algebra/theory/` → `algebra/theory`: the route of a router path (the router strips the base). */
export const routeOf = (pathname: string): string =>
  pathname
    .split("/")
    .filter((part) => part !== "")
    .join("/");

const jsonLd = (data: object): string => {
  // A `</script>` inside a title must not close the script tag: `<` goes as its JSON escape.
  const json = JSON.stringify(data).replaceAll("<", String.raw`\u003c`);
  return `<script type="application/ld+json">${json}</script>`;
};

/** `datePublished`/`dateModified` from git, only when known: a build date would be a lie. */
const dates = (page: SitePage): object => ({
  ...(page.created !== undefined && { datePublished: page.created }),
  ...(page.modified !== undefined && { dateModified: page.modified }),
});

const structuredData = (page: SitePage): object[] => {
  if (page.route === "") {
    return [
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        description: page.description,
        inLanguage: "ru",
        name: SITE_NAME,
        url: SITE_URL,
      },
    ];
  }
  const trail = [{ name: SITE_NAME, route: "" }, ...page.crumbs, page];
  const webPage = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    description: page.description,
    inLanguage: "ru",
    name: page.name,
    url: pageUrl(page.route),
    ...dates(page),
  };
  const crumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((crumb, at) => ({
      "@type": "ListItem",
      item: pageUrl(crumb.route),
      name: crumb.name,
      position: at + 1,
    })),
  };
  return [crumbs, webPage];
};

const imageTags = (page: SitePage, imageBase: string): string[] => [
  `<meta property="og:image" content="${escapeHtml(new URL(pageOgImagePath(page), imageBase).href)}" />`,
  `<meta property="og:image:width" content="${String(OG_IMAGE_SIZE.width)}" />`,
  `<meta property="og:image:height" content="${String(OG_IMAGE_SIZE.height)}" />`,
  `<meta property="og:image:alt" content="${escapeHtml(page.cover === undefined ? ogImageAlt(page.image) : page.name)}" />`,
  '<meta name="twitter:card" content="summary_large_image" />',
];

/**
Goes right before `</head>`: the address search engines should keep, the preview picture, the source,
the crumbs.
*/
export const headTags = (page: SitePage, imageBase = SITE_URL): string => {
  const url = escapeHtml(pageUrl(page.route));
  const source = [
    `<link rel="alternate" type="text/markdown" href="${escapeHtml(markdownUrl(page.route))}" />`,
  ];
  const dateTags = [
    ...(page.created === undefined
      ? []
      : [
          // Open Graph reads `property`; Yandex documents the same tag with `name` for its snippet date.
          `<meta property="article:published_time" content="${escapeHtml(page.created)}" />`,
          `<meta name="article:published_time" content="${escapeHtml(page.created)}" />`,
        ]),
    ...(page.modified === undefined
      ? []
      : [`<meta property="article:modified_time" content="${escapeHtml(page.modified)}" />`]),
  ];
  // Yandex alone may match a page by its `keywords`.
  const keywords =
    page.keywords === undefined || page.keywords.length === 0
      ? []
      : [`<meta name="keywords" content="${escapeHtml(page.keywords.join(", "))}" />`];
  return [
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:url" content="${url}" />`,
    ...imageTags(page, imageBase),
    ...source,
    `<link rel="alternate" type="text/plain" href="${LLMS_URL}" title="llms.txt" />`,
    ...dateTags,
    ...keywords,
    ...structuredData(page).map((data) => jsonLd(data)),
  ].join("\n    ");
};

type FallbackContent = {
  /** Where this copy of the site is deployed: its Markdown is read there. */
  readonly base?: string | undefined;
  readonly linksOnly?: boolean;
  /** A not-found page has no Markdown of its own: skip the page-specific link. */
  readonly isNotFound?: boolean;
  /** A course page lists the Markdown of its lectures and documents; the home page, its courses. */
  readonly children?: readonly SitePage[];
  /** The lectures of the same course on either side of a lecture; absent at the ends. */
  readonly neighbours?: undefined | { readonly next?: SitePage; readonly previous?: SitePage };
};

const SITEMAP_URL = `${SITE_URL}sitemap.xml`;

const anchor = (href: string, text: string): string => `<a href="${escapeHtml(href)}">${text}</a>`;

/** Plain links to the home page, the crumbs, the neighbouring lectures and the sitemap. */
const navigationLinks = (
  page: SitePage,
  { isNotFound = false, neighbours = {} }: Pick<FallbackContent, "isNotFound" | "neighbours">,
): string[] => {
  const pageLink = (target: Crumb): string =>
    anchor(pageUrl(target.route), escapeHtml(target.name));
  const neighbour = (label: string, target: SitePage | undefined): string[] =>
    target === undefined ? [] : [`${label}: ${pageLink(target)}`];
  return [
    ...(!isNotFound && page.route === "" ? [] : [anchor(SITE_URL, escapeHtml(SITE_NAME))]),
    ...page.crumbs.map((crumb) => pageLink(crumb)),
    ...neighbour("Предыдущая лекция", neighbours.previous),
    ...neighbour("Следующая лекция", neighbours.next),
    anchor(SITEMAP_URL, "Карта сайта (sitemap.xml)"),
  ];
};

const hintItems = (route: string, base: string): string[] => {
  const { about, links } = markdownHints(route);
  const items = links.map((link) => {
    const url = markdownUrl(link.route, base);
    return `${link.label}: ${anchor(url, escapeHtml(url))}`;
  });
  return about === undefined ? items : [escapeHtml(about), ...items];
};

/**
Navigation and source links for readers without JavaScript and HTML-to-Markdown converters.
Rendered pages already have their own heading; the 404 and data-less shells need one here.
*/
export const fallbackBody = (
  page: SitePage,
  {
    base = SITE_URL,
    children = [],
    isNotFound = false,
    linksOnly = false,
    neighbours,
  }: FallbackContent = {},
): string => {
  // A course page lists its lectures and documents: the page and its Markdown, one step to any of them.
  const sources = children.map(
    (child) =>
      `<li>${anchor(pageUrl(child.route), escapeHtml(child.name))} (${anchor(markdownUrl(child.route, base), "Markdown")})</li>`,
  );
  const links = [
    ...(isNotFound ? [] : hintItems(page.route, base)),
    ...(page.pdf === undefined ? [] : [anchor(SITE_URL + page.pdf, "PDF")]),
    `Все страницы со ссылками на Markdown: ${anchor(LLMS_URL, LLMS_URL)}`,
    anchor(REPO_URL, "Исходники всех конспектов на GitHub"),
    ...navigationLinks(page, { isNotFound, neighbours }),
  ];
  const items = links.map((item) => `<li>${item}</li>`).join("");
  return [
    `<div class="${FALLBACK_CLASS}">`,
    ...(linksOnly
      ? []
      : [`<h1>${escapeHtml(page.name)}</h1>`, `<p>${escapeHtml(page.description)}</p>`]),
    `<ul>${items}</ul>`,
    ...(sources.length === 0 ? [] : ["<p>Страницы раздела:</p>", `<ul>${sources.join("")}</ul>`]),
    "</div>",
  ].join("");
};

export const sitemapXml = (pages: readonly SitePage[]): string =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...pages.map((page) => {
      const lastmod =
        page.modified === undefined ? "" : `<lastmod>${escapeHtml(page.modified)}</lastmod>`;
      return `  <url><loc>${escapeHtml(pageUrl(page.route))}</loc>${lastmod}</url>`;
    }),
    "</urlset>",
    "",
  ].join("\n");

const SEARCH_BOTS = ["Googlebot", "Yandex", "bingbot"] as const;

/**
Search engines index the HTML pages (`/<route>/`) and still need `/data/*` to render the SPA,
so only the raw Markdown mirrors and `llms.txt` are withheld from them.
LLM fetchers fall under `User-agent: *` and keep full access to `*.md` and `llms.txt`.
*/
export const robotsTxt = (): string =>
  [
    ...SEARCH_BOTS.flatMap((bot) => [
      `User-agent: ${bot}`,
      "Allow: /",
      "Disallow: /*.md$",
      "Disallow: /llms.txt$",
      "",
    ]),
    "User-agent: *",
    "Allow: /",
    "",
    `Sitemap: ${SITE_URL}sitemap.xml`,
    "",
  ].join("\n");

export type LlmsSection = {
  readonly pages: readonly SitePage[];
  readonly title: string;
};

/** The link goes to the Markdown: the source an LLM reads best (the page copy has the text too). */
const llmsLine = (page: SitePage): string =>
  `- [${page.name}](${markdownUrl(page.route)}): ${page.description}. Страница: ${pageUrl(page.route)}`;

/** https://llmstxt.org: a map of the site with links to the Markdown each page is built from. */
export const llmsTxt = (summary: string, sections: readonly LlmsSection[]): string =>
  [
    `# ${SITE_NAME}`,
    "",
    `> ${summary}`,
    "",
    SITE_CONTENTS,
    "",
    `Оценки студента по ФИО и группе отдает API без ключа и входа. Как им пользоваться: ${markdownUrl(GRADES_SCOPE)}`,
    "",
    "Сайт — одностраничное приложение; HTML каждой страницы содержит и её текст (формулы — LaTeX), но точнее всего Markdown:",
    "добавь `.md` к адресу любой страницы без последнего слеша (`/algebra/theory/` → `/algebra/theory.md`). То же самое лежит по адресу `/algebra/theory/index.md`.",
    "Страницы длиннее 90 тыс. символов есть и по частям: оглавление со ссылками — в начале страницы. " +
      `Инструменты чтения веб-страниц могут пересказать или обрезать текст. Если нужны точные формулировки и есть терминал, скачай файл: \`curl -sO ${markdownUrl("algebra/theory")}\`.`,
    `Исходники: весь репозиторий — ${REPO_URL}, конспекты лекций — \`content/notes/<курс>/<week_id>.md\`, теория курса — \`content/theory/<курс>.md\`,`,
    "программа учебной дисциплины — `content/pud/<курс>.yaml`, подготовка к контрольным и коллоквиумам — `content/prep/<курс>/<id>.md`,",
    "другие конспекты — `content/extra/<курс>/<week_id>.md`.",
    "Формулы — LaTeX, блоки (определения, теоремы, задачи) — fenced divs Pandoc с метками вида `{#thm:lec04:laplace}`.",
    ...sections.flatMap(({ pages, title }) => [
      "",
      `## ${title}`,
      "",
      ...pages.map((page) => llmsLine(page)),
    ]),
    "",
  ].join("\n");
