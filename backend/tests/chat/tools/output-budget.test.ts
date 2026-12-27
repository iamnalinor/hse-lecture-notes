import { afterEach, expect, spyOn, test } from "bun:test";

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
const fetchSpy = spyOn(globalThis, "fetch");
afterEach(() => {
  fetchSpy.mockReset();
});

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
    fetchSpy.mockImplementation(bankFetch);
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
