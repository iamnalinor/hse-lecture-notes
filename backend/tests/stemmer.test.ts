import { describe, expect, test } from "bun:test";

import { stemRussianWord, tokenizeAndStem } from "../src/stemmer";

describe("stemmer", () => {
  test("Russian Snowball stemmer stems inflection forms identically", () => {
    expect(stemRussianWord("делимости")).toBe(stemRussianWord("делимость"));
    expect(stemRussianWord("простыми")).toBe(stemRussianWord("простых"));
    expect(tokenizeAndStem("Основная теорема арифметики")).toEqual([
      "основн",
      "теорем",
      "арифметик",
    ]);
  });
});
