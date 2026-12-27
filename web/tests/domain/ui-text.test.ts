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

/** «Откройте», «повторите», «оставьте»: the same «вы» without the pronoun. */
const PLURAL_IMPERATIVE = /\p{Script=Cyrillic}(?:йте|ите|ьте)(?:сь)?$/u;

const YOU_PLURAL = new Set(["вы", "вас", "вам", "вами", "ваш", "ваша", "ваше", "ваши", "вашу"]);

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
    const bad = WORDS.filter(
      ({ word }) => YOU_PLURAL.has(word) || (PLURAL_IMPERATIVE.test(word) && word !== "сайте"),
    );
    expect(bad.map(({ file, word }) => `${file}: ${word}`)).toEqual([]);
  });
});
