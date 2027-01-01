import { describe, expect, it } from "vitest";

import {
  legalGroup,
  type MarkdownPart,
  plainGroup,
  splitMarkdown,
  theoryGroup,
} from "../../scripts/markdown-parts.ts";
import { pageMarkdownFiles } from "../../scripts/page-markdown.ts";

const filler = (length: number): string => "слово ".repeat(Math.ceil(length / 6)).trim();
const section = (heading: string, length: number, extra = ""): string =>
  `${heading}\n\n${extra}${filler(length)}\n`;
const ids = (parts: readonly MarkdownPart[]): string[] => parts.map(({ id }) => id);
const outline = (parts: readonly MarkdownPart[]): [string, readonly string[]][] =>
  parts.map(({ id, sections }) => [id, sections]);
const page = {
  crumbs: [],
  description: "",
  image: "site",
  name: "Документ",
  pdf: undefined,
  route: "legal/doc",
  source: "legal/doc.md",
} as const;

describe("parts of a long page", () => {
  it("leave a page that is read whole alone", () => {
    expect(splitMarkdown(section("# Раздел", 80_000), plainGroup)).toEqual([]);
  });

  it("collect neighbouring sections up to the target length", () => {
    const markdown = ["# А", "# Б", "# В", "# Г"].map((h) => section(h, 25_000)).join("\n");
    const mixed = `${markdown}\n${section("# Д", 10_000)}`;

    expect(outline(splitMarkdown(mixed, plainGroup))).toEqual([
      ["part-1", ["А"]],
      ["part-2", ["Б"]],
      ["part-3", ["В"]],
      ["part-4", ["Г", "Д"]],
    ]);
  });

  it("take only headings of the top level outside code blocks", () => {
    const code = "```c\n# не заголовок\n```\n\n## Подраздел\n\n";
    const markdown = `${section("# А", 50_000, code)}\n${section("# Б", 50_000)}`;

    expect(outline(splitMarkdown(markdown, plainGroup))).toEqual([
      ["part-1", ["А"]],
      ["part-2", ["Б"]],
    ]);
  });

  it("keep the appendices of an HSE document apart and give every part its footnotes", () => {
    const markdown = [
      "---\ntitle: Документ\n---\n",
      section("## Понятия[]{#sec_1} {#sec_glossary}", 30_000, "Сноска[^fn_1]. "),
      section("## Раздел II {#sec_2}", 30_000, "Сноска[^fn_2]. "),
      "[^fn_1]: Первая.\n\n    Второй абзац первой.\n\n[^fn_2]: Вторая.\n",
      section("## Приложение 2. Регламент {#app_2}", 20_000),
      section("## Приложение 5. Порядок {#app_5}", 20_000),
    ].join("\n");
    const parts = splitMarkdown(markdown, legalGroup);
    const [first, second] = parts;

    expect(ids(parts)).toEqual(["main-1", "main-2", "app-2", "app-5"]);
    expect(first?.sections).toEqual(["Понятия"]);
    expect(first?.text).toContain("[^fn_1]: Первая.\n\n    Второй абзац первой.");
    expect(first?.text).not.toContain("Вторая");
    expect(second?.text).toMatch(/\[\^fn_2\]: Вторая\.$/u);
  });

  it("split theory by the topics of the lectures and repeat the conventions", () => {
    const relations = { id: "relations", title: "Отношения" };
    const topics = new Map([
      [1, relations],
      [2, { id: "counting", title: "Комбинаторика" }],
      [3, relations],
    ]);
    const markdown = [
      section("# Соглашения курса", 1000, "Знаки. "),
      section("# 1. Функции", 10_000),
      section("# 2. Сочетания", 70_000),
      section("# 3. Порядки", 10_000),
    ].join("\n");
    const parts = splitMarkdown(markdown, theoryGroup(topics));

    expect(outline(parts)).toEqual([
      ["relations", ["1. Функции", "3. Порядки"]],
      ["counting", ["2. Сочетания"]],
    ]);
    expect(parts.every(({ text }) => text.startsWith("# Соглашения курса\n\nЗнаки."))).toBe(true);
    expect(() => splitMarkdown(`${markdown}\n# 4. Графы\n`, theoryGroup(topics))).toThrow(
      "no lecture with a topic",
    );
  });

  it("fail when a part would still be cut", () => {
    expect(() => splitMarkdown(section("# А", 95_000), plainGroup)).toThrow("part part is longer");
    expect(() => splitMarkdown(filler(95_000), plainGroup)).toThrow("no sections");
  });
});

describe("files of a long page", () => {
  const source = `---\ntitle: Документ\n---\n\n${section("## I. Общее", 60_000)}\n${section("## Приложение 1. Форма", 40_000)}`;
  const files = new Map(
    pageMarkdownFiles(page, source, { base: "https://x.test/", groupOf: legalGroup }),
  );

  it("keep the full text under a table of the parts", () => {
    const text = files.get("legal/doc.md") ?? "";

    expect(files.get("legal/doc/index.md")).toBe(text);
    expect(text.startsWith("---\ntitle: Документ\n---\n\n> Страница длинная, 100 тыс.")).toBe(true);
    expect(text).toContain(
      "> - [Основной текст](https://x.test/legal/doc/main.md) (60 тыс. символов): I. Общее\n" +
        "> - [Приложение 1. Форма](https://x.test/legal/doc/app-1.md) (40 тыс. символов)\n",
    );
    expect(text).toContain("curl -sO https://x.test/legal/doc.md");
    expect(text.endsWith(section("## Приложение 1. Форма", 40_000))).toBe(true);
  });

  it("give images the address of the page data, whole page and parts alike", () => {
    const images = '![Форма](fig/a.png)\n\n<img src="fig/b.png" alt="" />\n\n[ссылка](fig/c.png)\n';
    const url = "https://x.test/data/legal/doc/fig";
    const written = pageMarkdownFiles(page, `${source}\n${images}`, {
      base: "https://x.test/",
      groupOf: legalGroup,
    });
    const withImages = written.filter(([, text]) => text.includes("a.png"));

    expect(withImages.map(([path]) => path)).toEqual([
      "legal/doc.md",
      "legal/doc/index.md",
      "legal/doc/app-1.md",
    ]);
    for (const [, text] of withImages) {
      expect(text).toContain(`![Форма](${url}/a.png)`);
      expect(text).toContain(`<img src="${url}/b.png"`);
      expect(text).toContain("[ссылка](fig/c.png)");
    }
  });

  it("lead from a part to the next one and to the contents", () => {
    const main = files.get("legal/doc/main.md");
    const appendix = files.get("legal/doc/app-1.md");

    expect(main).toContain(
      "Часть 1 из 2, [оглавление и полный текст](https://x.test/legal/doc.md)",
    );
    expect(main).toContain(
      "Следующая часть: [Приложение 1. Форма](https://x.test/legal/doc/app-1.md)",
    );
    expect(appendix).toContain("Это последняя часть");
  });
});
