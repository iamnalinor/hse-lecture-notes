import { describe, expect, it } from "vitest";

import type { LabelIndex, SearchEntry } from "#web/domain/schemas.ts";

import { hitPath, prepareIndex, queryTerms, search, snippetOf } from "#web/domain/search.ts";

const entry = (anchor: string, heading: string, text: string): SearchEntry => ({
  anchor,
  course: "algebra",
  doc: "05_laplace",
  heading,
  lecture: 5,
  text,
});

const ENTRIES = prepareIndex([
  entry("sec:minors", "Миноры", "Дополняющий минор элемента $a_{ij}$ — определитель."),
  entry("thm:laplace", "Теорема 5.11 (разложение по строке)", "Для любого $i$ верно…"),
  entry("rem:x", "Замечание 5.12", "Ёлка и миноры встречаются в тексте."),
]);

const LABELS: LabelIndex = {
  algebra: {
    "thm:laplace": {
      id: "thm:laplace",
      lecture: 5,
      name: "Теорема",
      number: "5.11",
      title: "разложение по строке",
      type: "theorem",
      weekId: "05_laplace",
    },
  },
};

describe("queryTerms", () => {
  it("lowercases, drops the ending of long words, keeps numbers whole", () => {
    expect(queryTerms("Миноры, теорема 5.11!")).toStrictEqual(["мино", "теоре", "5.11"]);
  });

  it("reads «ё» as «е»", () => {
    expect(queryTerms("ёлка")).toStrictEqual(["елка"]);
  });

  it("keeps multi-level legal clause numbers whole and trims trailing dots", () => {
    const deep = ["2", "1", "2", "3"].join(".");
    expect(queryTerms(`п. ${deep}.`)).toStrictEqual(["п", deep]);
    expect(queryTerms("2.1.")).toStrictEqual(["2.1"]);
  });

  it("trims long runs of dots around query terms", () => {
    const dots = ".".repeat(30_000);
    expect(queryTerms(`${dots}2.1${dots}`)).toStrictEqual(["2.1"]);
    expect(queryTerms(dots)).toStrictEqual([]);
  });
});

describe("search", () => {
  it("puts the label with the exact number first", () => {
    const [first] = search(ENTRIES, LABELS, "5.11");
    expect(first?.anchor).toBe("thm:laplace");
    expect(first?.heading).toBe("Теорема 5.11 (разложение по строке)");
  });

  it("does not take 5.1 for 5.11", () => {
    expect(search(ENTRIES, LABELS, "5.1")).toStrictEqual([]);
  });

  it("matches multi-level legal clause numbers without matching sub-clauses or prefixes", () => {
    const deep = ["2", "1", "2", "3"].join(".");
    const legal = prepareIndex([
      {
        anchor: "p_2_1",
        course: "legal",
        doc: "popatkus",
        heading: "П. 2.1",
        lecture: 0,
        text: `См. п. ${deep} и п. 1.2.1.`,
      },
      {
        anchor: "p_2_1_2_3",
        course: "legal",
        doc: "popatkus",
        heading: `П. ${deep}`,
        lecture: 0,
        text: "Пересдача проводится комиссией.",
      },
      {
        anchor: "p_4",
        course: "legal",
        doc: "popatkus",
        heading: "П. 4",
        lecture: 0,
        text: "См. п. 1.2.1.",
      },
    ]);
    expect(search(legal, {}, deep).map((hit) => hit.anchor)).toStrictEqual(["p_2_1_2_3", "p_2_1"]);
    expect(search(legal, {}, "2.1").map((hit) => hit.anchor)).toStrictEqual(["p_2_1"]);
    expect(search(legal, {}, "2.1.").map((hit) => hit.anchor)).toStrictEqual(["p_2_1"]);
    expect(search(legal, {}, "2.1.2")).toStrictEqual([]);
  });

  it("ranks a heading match above a text match", () => {
    expect(search(ENTRIES, LABELS, "миноры").map((hit) => hit.anchor)).toStrictEqual([
      "sec:minors",
      "rem:x",
    ]);
  });

  it("needs every word and matches only at a word start", () => {
    expect(search(ENTRIES, LABELS, "минор строке")).toStrictEqual([]);
    expect(search(ENTRIES, LABELS, "инор")).toStrictEqual([]);
  });

  it("does not match the TeX of a formula", () => {
    expect(search(ENTRIES, LABELS, "a_")).toStrictEqual([]);
    expect(search(ENTRIES, LABELS, "ij")).toStrictEqual([]);
  });

  it("ignores an empty query", () => {
    expect(search(ENTRIES, LABELS, "  ")).toStrictEqual([]);
  });

  it("names the course of a note outside the catalog from its entry", () => {
    const extra = prepareIndex([
      {
        ...entry("rem:lec04:lines", "Семь красных линий", "Линии перпендикулярны."),
        course: "extra/vvpi",
        course_name: "Введение в программную инженерию",
        doc: "04_dec16_seminar",
      },
    ]);
    expect(search(extra, {}, "линий")).toMatchObject([
      { course: "extra/vvpi", courseName: "Введение в программную инженерию" },
    ]);
  });
});

describe("snippetOf", () => {
  it("marks whole matched words and keeps formulas", () => {
    expect(snippetOf("Минор элемента $a_{ij}$ — миноры", ["мино"])).toStrictEqual([
      { kind: "mark", value: "Минор" },
      { kind: "text", value: " элемента " },
      { kind: "math", value: "a_{ij}" },
      { kind: "text", value: " — " },
      { kind: "mark", value: "миноры" },
    ]);
  });

  it("never cuts a formula when it trims a long text", () => {
    const text = `${"слово ".repeat(20)}$x + y$ ${"слово ".repeat(40)}цель`;
    const parts = snippetOf(text, ["цель"]);
    expect(parts[0]).toStrictEqual({ kind: "text", value: "…" });
    expect(parts.some((part) => part.kind === "math" && part.value !== "x + y")).toBe(false);
    expect(parts.at(-1)).toStrictEqual({ kind: "mark", value: "цель" });
  });
});

it("finds the legal document by either title and displays the canonical one", () => {
  const title = "Порядок отчисления студентов НИУ ВШЭ";
  const officialTitle =
    "Порядок отчисления студентов Национального исследовательского университета «Высшая школа экономики»";
  const index = prepareIndex([
    {
      ...entry("", "Порядок отчисления", officialTitle),
      course: "legal",
      doc: "withdrawal",
      excerpt: title,
    },
  ]);

  for (const query of [officialTitle, title]) {
    const [hit] = search(index, {}, query);
    expect(hit?.doc).toBe("withdrawal");
    expect(hit?.snippet.map((part) => part.value).join("")).toBe(title);
  }
});

describe("hitPath", () => {
  it("opens a prep page found as a whole without an anchor", () => {
    const quiz = prepareIndex([
      {
        ...entry("", "Подготовка к квизу 5: подсчет пределов", "Математический анализ матан"),
        course: "calculus",
        doc: "quiz_limits",
        excerpt: "",
      },
    ]);
    const [hit] = search(quiz, {}, "квиз 5 матан");
    expect(hit === undefined ? undefined : hitPath(hit)).toBe("/calculus/quiz_limits/");
    expect(hit?.snippet).toStrictEqual([]);
  });
});
