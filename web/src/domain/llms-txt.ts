/** `llms.txt`: the map of the site for LLMs. */
import { SITE_CONTENTS } from "./markdown-hints.ts";
import { GRADES_SCOPE } from "./paths.ts";
import { markdownUrl, pageUrl, REPO_URL, SITE_NAME, SITE_URL, type SitePage } from "./seo.ts";

export type LlmsSection = {
  readonly pages: readonly SitePage[];
  readonly title: string;
};

/** The link goes to the Markdown: the source an LLM reads best (the page copy has the text too). */
const llmsLine = (page: SitePage, base: string): string =>
  `- [${page.name}](${markdownUrl(page.route, base)}): ${page.description}. Страница: ${pageUrl(page.route, base)}`;

/** https://llmstxt.org: a map of the site with links to the Markdown each page is built from. */
export const llmsTxt = (
  summary: string,
  sections: readonly LlmsSection[],
  base = SITE_URL,
): string =>
  [
    `# ${SITE_NAME}`,
    "",
    `> ${summary}`,
    "",
    SITE_CONTENTS,
    "",
    `Оценки студента по ФИО и группе отдает API без ключа и входа. Как им пользоваться: ${markdownUrl(GRADES_SCOPE, base)}`,
    "",
    "Сайт — одностраничное приложение; HTML каждой страницы содержит и её текст (формулы — LaTeX), но точнее всего Markdown:",
    "добавь `.md` к адресу любой страницы, кроме eJudge, без последнего слеша (`/algebra/theory/` → `/algebra/theory.md`). То же самое лежит по адресу `/algebra/theory/index.md`.",
    "Страницы длиннее 90 тыс. символов есть и по частям: оглавление со ссылками — в начале страницы. " +
      `Инструменты чтения веб-страниц могут пересказать или обрезать текст. Если нужны точные формулировки и есть терминал, скачай файл: \`curl -sO ${markdownUrl("algebra/theory", base)}\`.`,
    `Исходники: весь репозиторий — ${REPO_URL}, конспекты лекций — \`content/notes/<курс>/<week_id>.md\`, теория курса — \`content/theory/<курс>.md\`,`,
    "программа учебной дисциплины — `content/pud/<курс>.yaml`, подготовка к контрольным и коллоквиумам — `content/prep/<курс>/<id>.md`,",
    "другие конспекты — `content/extra/<курс>/<week_id>.md`.",
    "Формулы — LaTeX, блоки (определения, теоремы, задачи) — fenced divs Pandoc с метками вида `{#thm:lec04:laplace}`.",
    ...sections.flatMap(({ pages, title }) => [
      "",
      `## ${title}`,
      "",
      ...pages.map((page) => llmsLine(page, base)),
    ]),
    "",
  ].join("\n");
