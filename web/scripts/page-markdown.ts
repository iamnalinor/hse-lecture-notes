/**
The Markdown files of a page: `<route>.md`, its copy at `<route>/index.md` and, for a long page, its
parts at `<route>/<part id>.md`. The page address keeps the full text, with a table of the parts on top.
*/
import { markdownUrl, SITE_URL, type SitePage } from "../src/domain/seo.ts";
import {
  checkPartLength,
  type GroupOf,
  type MarkdownPart,
  splitFrontMatter,
  splitMarkdown,
} from "./markdown-parts.ts";

type PartsOf = {
  /** Where this copy of the site is deployed. */
  readonly base?: string | undefined;
  readonly page: SitePage;
  readonly parts: readonly MarkdownPart[];
};

const size = (text: string): string => `${String(Math.round(text.length / 1000))} тыс. символов`;

const curlHint = (url: string): string =>
  `Инструменты чтения веб-страниц могут пересказать или обрезать текст. Если нужны точные формулировки и есть терминал, скачай файл и читай его по частям: \`curl -sO ${url}\``;

const partUrl = ({ base, page }: PartsOf, { id }: MarkdownPart): string =>
  markdownUrl(`${page.route}/${id}`, base);

const partLink = (of: PartsOf, part: MarkdownPart): string =>
  `[${part.title}](${partUrl(of, part)})`;

/** The full page with the table of its parts under the front matter. */
const withPartsTable = (of: PartsOf, markdown: string): string => {
  const { body, frontMatter } = splitFrontMatter(markdown);
  const table = of.parts.map((part) => {
    // An appendix is one section named like the part itself.
    const inside = part.sections.filter((heading) => heading !== part.title).join("; ");
    const line = `> - ${partLink(of, part)} (${size(part.text)})`;
    return inside === "" ? line : `${line}: ${inside}`;
  });
  const notice = [
    `> Страница длинная, ${size(markdown)}: при чтении текст может оборваться. По частям:`,
    ">",
    ...table,
    ">",
    `> ${curlHint(markdownUrl(of.page.route, of.base))}`,
  ];
  return `${frontMatter}\n${notice.join("\n")}\n\n${body.trimStart()}`;
};

/** The file of one part: what it belongs to, its text and the way to the next one. */
const partMarkdown = (of: PartsOf, part: MarkdownPart): string => {
  const at = of.parts.indexOf(part);
  const next = of.parts[at + 1];
  const contents = `[оглавление и полный текст](${markdownUrl(of.page.route, of.base)})`;
  const position = `Часть ${String(at + 1)} из ${String(of.parts.length)}`;
  const after =
    next === undefined ? "Это последняя часть" : `Следующая часть: ${partLink(of, next)}`;
  const contentsWithLinks = [
    `# ${of.page.name}. ${part.title}`,
    `> ${position}, ${contents}.\n>\n> ${curlHint(partUrl(of, part))}`,
    part.text,
    "---",
    `${after}. Все части: ${contents}.\n`,
  ].join("\n\n");
  checkPartLength(part.id, contentsWithLinks);
  return contentsWithLinks;
};

const FIGURE = /(?<!\\)(!\[(?:\\.|[^\]\\])*\]\(|<img\b[^>]*?\ssrc=")fig\//gu;

/** Rewrite links in the source before splitting, including bare URLs and LaTeX links.
Images are relative to the page data, not the Markdown file. */
const withPageUrls = (source: string, route: string, base = SITE_URL): string => {
  const markdown = base === SITE_URL ? source : source.replaceAll(SITE_URL, () => base);
  return markdown.replaceAll(FIGURE, (_, open: string) => `${open}${base}data/${route}/fig/`);
};

/** Paths in `dist/` and texts of all Markdown files of a page. */
export const pageMarkdownFiles = (
  page: SitePage,
  source: string,
  { base, groupOf }: { readonly base?: string | undefined; readonly groupOf: GroupOf },
): [path: string, text: string][] => {
  const markdown = withPageUrls(source, page.route, base);
  const parts = splitMarkdown(markdown, groupOf);
  const of = { base, page, parts };
  const text = parts.length === 0 ? markdown : withPartsTable(of, markdown);
  const files: [string, string][] = [
    [`${page.route}.md`, text],
    [`${page.route}/index.md`, text],
  ];
  const sources = new Map([[`${page.route}/index.md`, page.source ?? page.route]]);
  for (const part of parts) {
    const path = `${page.route}/${part.id}.md`;
    const label = `${part.groupId} (${part.title})`;
    const previous = sources.get(path);
    if (previous !== undefined) {
      throw new Error(`duplicate Markdown path ${path}: ${previous} and ${label}`);
    }
    sources.set(path, label);
    files.push([path, partMarkdown(of, part)]);
  }
  return files;
};
