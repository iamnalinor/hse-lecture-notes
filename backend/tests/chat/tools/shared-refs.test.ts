import { expect, test } from "bun:test";

import type { AgentToolRunner } from "../../../src/chat/tools/runner";

import { defined } from "../../../src/defined";
import { type CourseBlock, seedLecture } from "../../support/course";

const outline = [{ id: "sec:a", title: "Корни", level: 2 }];
const call = async (runner: AgentToolRunner, tool: string, args: Record<string, string>) => {
  type Block = {
    anchor_id: string;
    id?: string;
    proof_tex?: string;
    ref: string;
    statement_tex: string;
    truncated?: boolean;
  };
  const { output } = await runner.execute(tool, JSON.stringify(args));
  return JSON.parse(output) as Block & { blocks: Block[]; results: Block[] };
};
const document = { course: "algebra", doc_id: "11_lec" };

/** Hash ids do not follow the order of the notes: the first block here has the greater id. */
const twins: CourseBlock[] = [
  { id: "block:9", kind: "remark", anchor: "sec:a", text: "Первое про корни.", proof: "Раз." },
  { id: "block:1", kind: "remark", anchor: "sec:a", text: "Второе про корни.", proof: "Два." },
  { id: "block:5", kind: "lemma", anchor: "lem:x", text: "Лемма про корни." },
];

test("each of two blocks without a label is found and read by its own id", async () => {
  const runner = seedLecture(outline, twins)();
  const { results } = await call(runner, "search_materials", { query: "корни" });
  expect(results.map((r) => r.id ?? r.ref).toSorted((a, b) => a.localeCompare(b))).toEqual([
    "/algebra/11_lec#lem:x",
    "block:1",
    "block:9",
  ]);
  for (const { id, text, proof } of twins.slice(0, 2)) {
    expect(await call(runner, "read_block", { id })).toMatchObject({
      statement_tex: text,
      proof_tex: proof,
    });
  }
  // The shared ref leads to the first of them, in the order of the notes.
  const first = await call(runner, "read_block", { id: "/algebra/11_lec#sec:a" });
  expect(first.statement_tex).toBe("Первое про корни.");
});

test("read_document gives the id of every block whose anchor is shared, whole or as contents", async () => {
  const short = await call(seedLecture(outline, twins)(), "read_document", document);
  expect(short.blocks.map((b) => b.id)).toEqual(["block:9", "block:1", undefined]);

  const filler = Array.from({ length: 30 }, (_, i) => ({
    id: `block:f${i}`,
    kind: "lemma",
    anchor: `lem:f${i}`,
    text: "Слово ".repeat(90),
  }));
  const next = seedLecture(outline, [...twins, ...filler]);
  const { output } = await next().execute("read_document", JSON.stringify(document));
  const { sections } = JSON.parse(output) as { sections: { blocks: string[] }[] };
  expect(defined(sections[0]).blocks.slice(0, 3)).toEqual([
    "block:9 · remark · remark (11_lec)",
    "block:1 · remark · remark (11_lec)",
    "lem:x · lemma · lemma (11_lec)",
  ]);
});

const part = (n: number) => `${"Рассказ о корнях. ".repeat(200)}Конец части ${n}.`;

test("the prose of a section with definitions is shown, and the end of a long one can be read", async () => {
  const runner = seedLecture(outline, [
    { id: "block:d", kind: "definition", anchor: "def:x", text: "Корень." },
    {
      id: "block:p1",
      kind: "section",
      anchor: "sec:a",
      title: "Корни (часть 1 из 2)",
      text: part(1),
    },
    {
      id: "block:p2",
      kind: "section",
      anchor: "sec:a",
      title: "Корни (часть 2 из 2)",
      text: part(2),
    },
  ])();
  const { blocks } = await call(runner, "read_document", { ...document, section_id: "sec:a" });
  const parts = blocks.filter((b) => b.anchor_id === "sec:a");
  expect(parts.map((b) => b.truncated)).toEqual([true, true]);
  const last = await call(runner, "read_block", { id: defined(parts[1]?.id) });
  expect(last.statement_tex).toBe(part(2));
});

test("a labelled figure is read by its ref but does not repeat its block elsewhere", async () => {
  const tikz = String.raw`\draw (0,0) circle (1);`;
  const runner = seedLecture(outline, [
    { id: "block:s", kind: "section", anchor: "sec:a", title: "Корни", text: `Корни. ${tikz}` },
    { id: "block:f", kind: "figure", anchor: "fig:roots", title: "Корни из единицы", text: tikz },
  ])();
  const figure = await call(runner, "read_block", { id: "/algebra/11_lec#fig:roots" });
  expect(figure.statement_tex).toBe(tikz);
  const { results } = await call(runner, "search_materials", { query: "корни" });
  expect(results.map((r) => r.id)).toEqual(["block:s"]);
  for (const args of [document, { ...document, section_id: "sec:a" }]) {
    const { blocks } = await call(runner, "read_document", args);
    expect(blocks.map((b) => b.anchor_id)).toEqual(["sec:a"]);
  }
});
