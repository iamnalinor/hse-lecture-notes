import { describe, expect, it } from "vitest";

import type { TicketBank, TicketQuestion } from "#web/domain/schemas.ts";

import {
  bankTopics,
  drawTicket,
  nextSimilar,
  officialLists,
  questionNumbers,
  refsWithProof,
  swapQuestion,
} from "#web/domain/tickets.ts";

const question = (id: string, kind: string, topic: string): TicketQuestion => ({
  answer: "",
  id,
  kind,
  refs: [],
  solution: "",
  text: `<p>${id}</p>`,
  topic,
});

const BANK: TicketBank = {
  lists: {},
  questions: [
    question("p1", "proof", "a"),
    question("p2", "proof", "a"),
    question("p3", "proof", "b"),
    question("p4", "proof", "c"),
    question("d1", "definition", "a"),
    question("d2", "definition", "b"),
    question("d3", "definition", "c"),
    question("d4", "definition", "d"),
  ],
  ticket: [
    { count: 2, joint: false, kind: "proof", points: "2 балла", proofs: true, title: "Теорема" },
    {
      count: 2,
      joint: false,
      kind: "definition",
      points: "",
      proofs: false,
      title: "Формулировка",
    },
  ],
  topics: { a: "A", b: "B", c: "C", d: "D" },
  topicGroups: [],
  topicSections: true,
};

const BANK_PART = { joint: false, points: "", proofs: false, title: "" };

/** A seeded generator: the same sequence of «random» numbers on every run. */
const seeded = (seed: number) => {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
};

const ids = (bank: TicketBank, random: () => number) =>
  drawTicket(bank, { random }).flatMap((part) => part.questions.map((entry) => entry.id));

describe("drawTicket", () => {
  it("follows the ticket format: parts in order, count questions of the part's kind", () => {
    const parts = drawTicket(BANK, { random: seeded(1) });
    expect(parts.map((part) => [part.title, part.points, part.proofs])).toStrictEqual([
      ["Теорема", "2 балла", true],
      ["Формулировка", "", false],
    ]);
    expect(parts[0]?.questions.map((entry) => entry.kind)).toStrictEqual(["proof", "proof"]);
    expect(parts[1]?.questions.map((entry) => entry.kind)).toStrictEqual([
      "definition",
      "definition",
    ]);
  });

  it("never repeats a question and takes topics that are not used yet", () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const drawn = drawTicket(BANK, { random: seeded(seed) }).flatMap((part) => part.questions);
      expect(new Set(drawn.map((entry) => entry.id)).size).toBe(4);
      // four topics, four questions: all of them different
      expect(new Set(drawn.map((entry) => entry.topic)).size).toBe(4);
    }
  });

  it("gives every topic the same chance, however many questions it has", () => {
    const uneven: TicketBank = {
      ...BANK,
      questions: [
        ...Array.from({ length: 9 }, (_, index) => question(`big${String(index)}`, "proof", "a")),
        question("small", "proof", "b"),
      ],
      ticket: [
        { count: 1, joint: false, kind: "proof", points: "", proofs: true, title: "Теорема" },
      ],
    };
    const random = seeded(7);
    const drawn = Array.from({ length: 1000 }, () => ids(uneven, random)[0]);
    const share = drawn.filter((id) => id === "small").length / drawn.length;
    expect(share).toBeGreaterThan(0.4);
    expect(share).toBeLessThan(0.6);
  });

  it("falls back to a repeated topic when the kind has no other", () => {
    const narrow: TicketBank = {
      ...BANK,
      questions: [question("p1", "proof", "a"), question("p2", "proof", "a")],
      ticket: [
        { count: 2, joint: false, kind: "proof", points: "", proofs: true, title: "Теорема" },
      ],
    };
    expect(ids(narrow, seeded(3)).toSorted((a, b) => a.localeCompare(b))).toStrictEqual([
      "p1",
      "p2",
    ]);
  });

  it("gives different tickets for different random numbers", () => {
    const tickets = new Set(
      Array.from({ length: 20 }, (_, seed) => ids(BANK, seeded(seed + 1)).join(",")),
    );
    expect(tickets.size).toBeGreaterThan(1);
  });

  it("returns fewer questions instead of failing when the bank is short", () => {
    const short: TicketBank = { ...BANK, questions: [question("p1", "proof", "a")] };
    expect(ids(short, seeded(1))).toStrictEqual(["p1"]);
  });

  it("takes one variant of a choice item, at random", () => {
    const choice: TicketBank = {
      ...BANK,
      questions: [
        question("c1", "claim", "a"),
        question("d1", "disprove", "b"),
        question("p1", "problem", "c"),
      ],
      ticket: [
        {
          oneOf: [
            [
              {
                count: 1,
                joint: false,
                kind: "claim",
                points: "1 балл",
                proofs: true,
                title: "Докажите",
              },
              {
                count: 1,
                joint: false,
                kind: "disprove",
                points: "1 балл",
                proofs: true,
                title: "Опровергните",
              },
            ],
            [
              {
                count: 1,
                joint: false,
                kind: "problem",
                points: "2 балла",
                proofs: false,
                title: "Задача",
              },
            ],
          ],
        },
      ],
    };
    const variants = new Set(
      Array.from({ length: 40 }, (_, seed) => ids(choice, seeded(seed + 1)).join(",")),
    );
    expect(variants).toStrictEqual(new Set(["c1,d1", "p1"]));
    expect(drawTicket(choice, { random: () => 0.99 }).map((part) => part.title)).toStrictEqual([
      "Задача",
    ]);
  });
});

const ref = (doc: string, id: string) => ({ doc, id });

describe("topic filter", () => {
  it("draws only from the chosen topics and drops parts left without questions", () => {
    const bank: TicketBank = {
      ...BANK,
      questions: [...BANK.questions, question("x1", "extra", "x")],
      ticket: [
        ...BANK.ticket,
        { count: 1, joint: false, kind: "extra", points: "", proofs: false, title: "Доп." },
      ],
    };
    const parts = drawTicket(bank, { random: seeded(3), topics: new Set(["a"]) });
    expect(parts.map((part) => part.kind)).toStrictEqual(["proof", "definition"]);
    expect(parts.flatMap((part) => part.questions).map((q) => q.topic)).toStrictEqual([
      "a",
      "a",
      "a",
    ]);
  });

  it("lists the topics in page order, only those a ticket can draw from", () => {
    const bank: TicketBank = {
      ...BANK,
      questions: [question("late", "proof", "z"), ...BANK.questions, question("e1", "extra", "e")],
      topics: { a: "A", b: "B", c: "C", d: "D", e: "E", z: "Z" },
    };
    expect(bankTopics(bank)).toStrictEqual(["a", "b", "c", "d", "z"]);
  });

  it("in a choice takes a variant that still has questions under the filter", () => {
    const bank: TicketBank = {
      ...BANK,
      questions: [
        question("t1", "task", "x"),
        question("s1", "short", "y"),
        question("s2", "short", "y"),
      ],
      ticket: [
        {
          oneOf: [
            [{ count: 1, joint: false, kind: "task", points: "", proofs: false, title: "Задача" }],
            [
              {
                count: 2,
                joint: false,
                kind: "short",
                points: "",
                proofs: false,
                title: "Два вопроса",
              },
            ],
          ],
        },
      ],
      topics: { x: "X", y: "Y" },
    };
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const parts = drawTicket(bank, { random: seeded(seed), topics: new Set(["y"]) });
      expect(parts.map((part) => part.kind)).toStrictEqual(["short"]);
    }
  });
});

describe("refsWithProof", () => {
  it("drops the lecture proof of a statement the page outlines", () => {
    const refs = [ref("04_x", "prop:lec04:transpose"), ref("kr1", "rem:kr1:proof-det-transpose")];
    expect([...refsWithProof(refs, "kr1")]).toEqual([]);
  });

  it("keeps the proof of a statement after the last outline", () => {
    const refs = [
      ref("05_x", "thm:lec05:weierstrass"),
      ref("colloq1", "rem:colloq1:proof-weierstrass"),
      ref("05_x", "prop:lec05:monotone-infinite"),
    ];
    expect([...refsWithProof(refs, "colloq1")]).toEqual(["prop:lec05:monotone-infinite"]);
  });

  it("keeps every proof when the page has no outline", () => {
    const refs = [ref("06_x", "thm:lec06:bw"), ref("colloq1", "rem:colloq1:bw-trap")];
    expect([...refsWithProof(refs, "colloq1")]).toEqual(["thm:lec06:bw", "rem:colloq1:bw-trap"]);
  });
});

describe("numbers and swaps", () => {
  const [proofs, definitions] = drawTicket(BANK, { random: () => 0 });

  it("numbers items of a joint task with letters under one number", () => {
    const parts = [definitions, proofs].flatMap((part) => part ?? []);
    expect(
      questionNumbers(parts.map((part) => ({ ...part, joint: part.kind === "definition" }))),
    ).toStrictEqual([
      ["1а", "1б"],
      ["2", "3"],
    ]);
  });

  it("swaps a question for another one of its kind and topic", () => {
    const d1 = question("d1", "definition", "a");
    const p1 = question("p1", "proof", "a");
    const parts = [
      { ...BANK_PART, kind: "definition", questions: [d1] },
      { ...BANK_PART, kind: "proof", questions: [p1] },
    ];
    expect(nextSimilar(BANK, parts, p1)?.id).toBe("p2");
    const swapped = swapQuestion(BANK, parts, p1);
    expect(swapped.flatMap((part) => part.questions.map(({ id }) => id))).toStrictEqual([
      "d1",
      "p2",
    ]);
    // d1 is alone in its kind and topic
    expect(swapQuestion(BANK, parts, d1)).toBe(parts);
  });
});

const listIds = (bank: TicketBank) =>
  officialLists(bank, "proof").map(({ questions, title }) => [
    title,
    ...questions.map(({ id }) => id),
  ]);

describe("officialLists", () => {
  it("is one list in the order of the bank by default", () => {
    expect(listIds(BANK)).toStrictEqual([["", "p1", "p2", "p3", "p4"]]);
  });

  it("follows the official order; a question may stand in two lists", () => {
    const proof = [
      { questions: ["p3", "p1", "p2"], title: "Модуль 1" },
      { questions: ["p1", "p4"], title: "Модуль 2" },
    ];
    expect(listIds({ ...BANK, lists: { proof } })).toStrictEqual([
      ["Модуль 1", "p3", "p1", "p2"],
      ["Модуль 2", "p1", "p4"],
    ]);
  });
});
