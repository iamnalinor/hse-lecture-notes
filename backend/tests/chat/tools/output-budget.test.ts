import { expect, spyOn, test } from "bun:test";

import type { Bank } from "../../../src/chat/tools/problem-bank";

import { runSampleProblems } from "../../../src/chat/tools/sample-problems";
import { answering } from "../../support/async";
import { type CourseBlock, seedLecture } from "../../support/course";

const blocks: CourseBlock[] = Array.from({ length: 40 }, (_, i) => ({
  id: `block:${i}`,
  kind: "theorem",
  anchor: `thm:lec11:t${i}`,
  title: `Теорема ${i} о корнях`,
  text: `Корни уравнения ${i}. `.repeat(30),
}));
const outline = Array.from({ length: 30 }, (_, i) => ({
  id: i === 0 ? "sec:a" : `sec:s${i}`,
  title: `Раздел ${i}`,
  level: 2,
}));
const nextTurn = seedLecture(outline, blocks);

const bank: Bank = {
  ticket: [{ kind: "rules", title: "Производные", count: 3 }],
  questions: ["q1", "q2", "q3"].map((id) => ({
    id,
    kind: "rules",
    text: `<p>${"Условие. ".repeat(20)}</p>`,
    solution: `<p>${"Шаг решения. ".repeat(600)}</p>`,
  })),
};
const bankFetch = answering(() => Response.json(bank)) as unknown as typeof fetch;
const calls: [string, Record<string, unknown>][] = [
  ["search_materials", { query: "корни" }],
  ["read_block", { id: "/algebra/11_lec#thm:lec11:t3" }],
  ["read_document", { course: "algebra" }],
  ["read_document", { course: "algebra", doc_id: "11_lec" }],
  ["read_document", { course: "algebra", doc_id: "11_lec", section_id: "sec:a" }],
  ["sample_problems", { course: "calculus", prep_id: "kr2" }],
  ["sample_problems", { course: "calculus", prep_id: "kr2", ids: ["q1", "q2"] }],
];

test.each(calls)(
  "%s %j: whatever is left of the turn, the output is whole JSON or none",
  async (tool, args) => {
    const originalFetch = globalThis.fetch;
    const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(bankFetch);
    try {
      for (const left of [1, 100, 199]) {
        const runner = nextTurn(left);
        const { output, step } = await runner.execute(tool, JSON.stringify(args));
        expect({ output, kind: step.kind }).toEqual({ output: "", kind: "note" });
        expect(runner.isOutputBudgetExhausted).toBe(true);
      }
      for (const left of [200, 300, 700, 1500, 3000, 6000, 11_000]) {
        const { output } = await nextTurn(left).execute(tool, JSON.stringify(args));
        expect(output.length).toBeLessThanOrEqual(left);
        expect(JSON.parse(output)).toBeObject();
      }
    } finally {
      fetchSpy.mockRestore();
      expect(globalThis.fetch).toBe(originalFetch);
    }
  },
);

test("a search step reports only the hits the model has seen", async () => {
  const query = JSON.stringify({ query: "корни" });
  type Found = { omitted?: number; results: unknown[] };
  const all = await nextTurn().execute("search_materials", query);
  const { results } = JSON.parse(all.output) as Found;
  const some = await nextTurn(1500).execute("search_materials", query);
  const fitted = JSON.parse(some.output) as Found;
  expect(fitted.results.length).toBeGreaterThan(0);
  expect(fitted.results.length + (fitted.omitted ?? 0)).toBe(results.length);
  expect(fitted.omitted).toBeGreaterThan(0);
  expect((some.step.res?.length ?? 0) + (some.step.more ?? 0)).toBe(fitted.results.length);
});

test("problems that do not fit are named, and a long walkthrough is shortened", async () => {
  const byIds = async (budget: number) => {
    type Sample = {
      omitted_ids?: string[];
      problems: { id: string; solution: string; truncated?: boolean }[];
    };
    const args = { course: "calculus", prep_id: "kr2", ids: ["q1", "q2", "q3"] };
    const { output, step } = await runSampleProblems(args, bankFetch, budget);
    expect(output.length).toBeLessThanOrEqual(budget);
    return { sample: JSON.parse(output) as Sample, count: step.count };
  };
  const one = await byIds(12_000);
  expect(one.sample.problems.map((p) => p.id)).toEqual(["q1"]);
  expect(one.sample.omitted_ids).toEqual(["q2", "q3"]);
  expect(one.sample.problems[0]?.truncated).toBeUndefined();
  expect(one.count).toBe(1);

  const short = await byIds(3000);
  expect(short.sample.problems[0]).toMatchObject({ id: "q1", truncated: true });
  expect(short.sample.problems[0]?.solution).toStartWith("Шаг решения.");
  expect(short.count).toBe(1);
});

test("a repeated call comes from the cache while it fits and is made again when it does not", async () => {
  const runner = nextTurn(14_000);
  const args = JSON.stringify({ course: "algebra", doc_id: "11_lec" });
  const first = await runner.execute("read_document", args);
  const second = await runner.execute("read_document", args);
  expect([first.fromCache, second.fromCache]).toEqual([false, true]);
  let last = second;
  while (!runner.isOutputBudgetExhausted) {
    last = await runner.execute("read_document", args);
    expect(JSON.parse(last.output)).toBeObject();
  }
  expect(last.fromCache).toBe(false);
});

test("a per-call limit of zero turns the tools off, whatever is left for the turn", async () => {
  const runner = nextTurn(60_000, 0);
  expect(runner.isOutputBudgetExhausted).toBe(true);
  const { output, step } = await runner.execute(
    "search_materials",
    JSON.stringify({ query: "корни" }),
  );
  expect({ output, kind: step.kind }).toEqual({ output: "", kind: "note" });
});

test("a result that does not fit is replaced by the longest notice the limit holds", async () => {
  const unsized = "x".repeat(50);
  const { output } = await nextTurn(60_000, 70).execute(unsized, "{}");
  expect(output).toBe('{"truncated":true,"error":"The result does not fit the output limit"}');
  const short = await nextTurn(60_000, 30).execute("read_document", "{");
  expect(short.output).toBe('{"truncated":true}');
  const none = await nextTurn(60_000, 10).execute("read_document", "{");
  expect(none.output).toBe("");
});

test("a refused sample keeps its guidance under a small budget", async () => {
  type Refused = {
    error: string;
    kinds?: { kind: string; title: string }[];
    kinds_left_out?: number;
  };
  const bank = await runSampleProblems({ course: "calculus", prep_id: "nope" }, bankFetch, 160);
  expect(bank.output.length).toBeLessThanOrEqual(160);
  expect((JSON.parse(bank.output) as Refused).error).toStartWith(
    "Unknown problem bank calculus/nope.",
  );
  const full = await runSampleProblems(
    { course: "calculus", prep_id: "kr2", kind: "nope" },
    bankFetch,
  );
  expect((JSON.parse(full.output) as Refused).kinds).toEqual([
    { kind: "rules", title: "Производные" },
  ]);
  const cut = await runSampleProblems(
    { course: "calculus", prep_id: "kr2", kind: "nope" },
    bankFetch,
    70,
  );
  expect(cut.output.length).toBeLessThanOrEqual(70);
  expect(JSON.parse(cut.output)).toMatchObject({ error: "Unknown problem type: nope", kinds: [] });
});

test("a hit found by its id survives a small budget with a shorter snippet", async () => {
  const args = JSON.stringify({ query: "thm:lec11:t3" });
  const full = await nextTurn().execute("search_materials", args);
  const cut = await nextTurn(60_000, 300).execute("search_materials", args);
  expect(cut.output.length).toBeLessThanOrEqual(300);
  expect(JSON.parse(cut.output)).toMatchObject({
    source: "exact_id",
    results: [{ ref: "/algebra/11_lec#thm:lec11:t3" }],
  });
  expect(cut.output.length).toBeLessThan(full.output.length);
});

test("a per-call limit smaller than a notice skips the tool", async () => {
  const runner = nextTurn(60_000, 1);
  expect(runner.isOutputBudgetExhausted).toBe(true);
  expect(await runner.execute("search_materials", '{"query":"thm:lec11:t3"}')).toMatchObject({
    output: "",
    step: { kind: "note" },
  });
});

test("an exact hit reports only a link the model received", async () => {
  const args = JSON.stringify({ query: "thm:lec11:t3" });
  const small = await nextTurn(200).execute("search_materials", args);
  expect(JSON.parse(small.output)).toMatchObject({
    results: [{ ref: "/algebra/11_lec#thm:lec11:t3" }],
  });
  const tiny = await nextTurn(60_000, 70).execute("search_materials", args);
  expect(tiny.step.links ?? []).toEqual([]);
  expect(tiny.step.res ?? []).toEqual([]);
});

type ReadDocReply = {
  blocks?: unknown[];
  more_omitted?: number;
  omitted?: unknown[];
  omitted_sections?: unknown[];
  sections?: unknown[];
  truncated?: boolean;
};

const wideCounterFixture = (kind: "section" | "toc", count: number) => {
  const manyOutline =
    kind === "toc"
      ? Array.from({ length: count }, (_, i) => ({
          id: `sec:s${i}`,
          title: `Раздел ${i}`,
          level: 2,
        }))
      : [{ id: "sec:a", title: "Раздел A", level: 2 }];
  const manyBlocks: CourseBlock[] = Array.from({ length: count }, (_, i) => ({
    id: `block:${i}`,
    kind: "theorem",
    anchor: `thm:lec11:t${i}`,
    title: `Теорема ${i}`,
    text: `Формулировка теоремы ${i}. `.repeat(12),
    ...(kind === "toc" && { section: `sec:s${i}` }),
  }));
  const args = JSON.stringify(
    kind === "toc"
      ? { course: "algebra", doc_id: "11_lec" }
      : { course: "algebra", doc_id: "11_lec", section_id: "sec:a" },
  );
  return {
    args,
    probeBase: kind === "toc" ? 2000 : 3500,
    run: seedLecture(manyOutline, manyBlocks),
  };
};

const shownCount = (kind: "section" | "toc", parsed: ReadDocReply): number =>
  kind === "toc"
    ? (parsed.sections?.length ?? 0) + (parsed.omitted_sections?.length ?? 0)
    : (parsed.blocks?.length ?? 0) + (parsed.omitted?.length ?? 0);

test.each([
  { count: 25, kind: "section" as const, targetOmitted: 10 },
  { count: 120, kind: "section" as const, targetOmitted: 100 },
  { count: 25, kind: "toc" as const, targetOmitted: 10 },
  { count: 120, kind: "toc" as const, targetOmitted: 100 },
])(
  "read_document ($kind) keeps content when more_omitted widens to $targetOmitted",
  async ({ count, kind, targetOmitted }) => {
    const { args, probeBase, run } = wideCounterFixture(kind, count);
    // Sweep every character across one item's width around the digit boundary where `more_omitted` crosses 10 or 100.
    const baseOut = await run(60_000, probeBase).execute("read_document", args);
    const exact = baseOut.output.length;
    let hasWideCounter = false;
    for (let budget = exact - 100; budget <= exact + 2; budget += 1) {
      const { output } = await run(60_000, budget).execute("read_document", args);
      expect(output.length).toBeLessThanOrEqual(budget);
      const parsed = JSON.parse(output) as ReadDocReply;
      expect(parsed.truncated).toBeUndefined();
      const shown = shownCount(kind, parsed);
      expect(shown).toBeGreaterThan(0);
      expect(shown + (parsed.more_omitted ?? 0)).toBe(count);
      hasWideCounter ||= (parsed.more_omitted ?? 0) >= targetOmitted;
    }
    expect(hasWideCounter).toBe(true);
  },
);
