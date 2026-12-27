import ts from "typescript";
import { describe, expect, it } from "vitest";

/** Every source file of the app as text. */
const SOURCES = import.meta.glob<string>("../../src/**/*.{json,ts,tsx}", {
  eager: true,
  import: "default",
  query: "?raw",
});

/** Every word of the sources, lowercase, with its file. */
const WORDS = Object.entries(SOURCES)
  // search.ts and parse-group-page.ts fold Cyrillic yo into ye, so they must include the literal characters.
  .filter(
    ([file]) =>
      !file.endsWith("/domain/search.ts") && !file.endsWith("/hse-adapter/parse-group-page.ts"),
  )
  .flatMap(([file, text]) =>
    text
      .matchAll(/\p{L}+/gu)
      .map((match) => ({
        file: file.replace("../../src/", ""),
        word: match[0].toLowerCase(),
      }))
      .toArray(),
  );

/** The Russian style guide permits Cyrillic yo for disambiguation and in proper names. */
const YO_WORDS = new Set([
  "всё",
  "всём",
  "её",
  "неё",
  "нём",
  "чём",
  "трём",
  "узнаём",
  "узнаёт",
  "нёбо",
  "рёбра",
  "пётр",
  "шрёдер",
]);
const YO_STEMS = ["совершённ", "чёрч", "эрдёш", "кёниг"];

const isAllowedYo = (word: string): boolean =>
  YO_WORDS.has(word) || YO_STEMS.some((stem) => word.startsWith(stem));

const YOU_PLURAL = new Set([
  "вы",
  "вас",
  "вам",
  "вами",
  "ваш",
  "ваша",
  "ваше",
  "ваши",
  "вашу",
  "вашего",
  "вашему",
  "вашей",
  "вашею",
  "вашим",
  "вашем",
  "вашими",
  "ваших",
]);

// Plain -ите also occurs in nouns such as «защите».
const ADDRESS_VERBS = new Set([
  "введите",
  "выберите",
  "повторите",
  "нажмите",
  "обновите",
  "укажите",
  "хотите",
  "войдите",
  "перейдите",
  "отправите",
  "сохраните",
  "напишите",
  "загрузите",
  "подождите",
  "разрешите",
  "подтвердите",
  "удалите",
  "получите",
  "посмотрите",
  "помогите",
  "решите",
  "найдите",
]);

const isPluralAddress = (word: string): boolean =>
  YOU_PLURAL.has(word) ||
  ADDRESS_VERBS.has(word) ||
  (word !== "сайте" && /(?:йте|ьте|йтесь|ьтесь|итесь|етесь)$/u.test(word));

const uiStrings = (file: string, text: string) => {
  const strings: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isJsxText(node)) {
      strings.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest));
  return strings;
};

describe("UI text", () => {
  it("scans the sources", () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(100);
    expect(WORDS.length).toBeGreaterThan(10_000);
  });

  it("writes «ё» only in the words Т27 allows", () => {
    const bad = WORDS.filter(({ word }) => word.includes("ё") && !isAllowedYo(word));
    expect(bad.map(({ file, word }) => `${file}: ${word}`)).toEqual([]);
  });

  it("addresses the user as «ты», never «вы»", () => {
    const bad = Object.entries(SOURCES).flatMap(([file, text]) =>
      uiStrings(file, text).flatMap(
        (value) =>
          value
            .toLowerCase()
            .match(/\p{Script=Cyrillic}+/gu)
            ?.filter((word) => isPluralAddress(word))
            .map((word) => ({ file, word })) ?? [],
      ),
    );
    expect(bad.map(({ file, word }) => `${file}: ${word}`)).toEqual([]);
  });
});

it.each([
  ["вы", true],
  ["вами", true],
  ["вашего", true],
  ["вашим", true],
  ["вашей", true],
  ["ваших", true],
  ["вашему", true],
  ["вашими", true],
  ["вашем", true],
  ["вашею", true],
  ["откройте", true],
  ["оставьте", true],
  ["попробуйте", true],
  ["останьтесь", true],
  ["старайтесь", true],
  ["вернитесь", true],
  ["остаетесь", true],
  ["введите", true],
  ["хотите", true],
  ["защите", false],
  ["сайте", false],
  ["лимите", false],
  ["открой", false],
])("classifies «%s» as plural address: %s", (word, expected) => {
  expect(isPluralAddress(word)).toBe(expected);
});
