import { expect, test } from "bun:test";

import type { Env } from "../../../src/types";

import { AgentToolRunner } from "../../../src/chat/tools/runner";
import { TrackedD1 } from "../../../src/db";
import { SqliteD1Shim } from "../../support/d1";

const LIMIT = 12_000;
type Block = { anchor: string; section: string; text: string };

type Shown = { anchor_id: string; statement_tex: string };
type Section = { blocks: Shown[]; omitted: Shown[]; more_omitted: number };

const outline = [
  { id: "sec:a", title: "Поле", level: 2 },
  { id: "sec:b", title: "Корни", level: 2 },
];

async function setup(blocks: Block[], total = 60_000) {
  await Promise.resolve();
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  shim.sqlite
    .query(
      `INSERT INTO course_documents (id, course, doc_kind, doc_id, order_index, title, date, outline_json, body_tex, content_hash, updated_at)
       VALUES ('d', 'algebra', 'lecture', '11_lec', 11, 'Комплексные числа', '2026-11-18', ?, '', 'h', 1)`,
    )
    .run(JSON.stringify(outline));
  for (const [i, b] of blocks.entries()) {
    shim.sqlite
      .query(
        `INSERT INTO course_blocks (id, course, doc_kind, doc_id, doc_order, block_order, block_kind, anchor_id, section_id, title, statement_tex, proof_tex, lemmas, content_hash, vectorized, updated_at)
         VALUES (?, 'algebra', 'lecture', '11_lec', 11, ?, 'theorem', ?, ?, ?, ?, '', '', 'h', 0, 1)`,
      )
      .run(`block:${"0".repeat(64)}${i}`, i, b.anchor, b.section, `теорема ${i}`, b.text);
  }
  const runner = new AgentToolRunner({
    env: { DB: shim.asD1() } as Env,
    db,
    currentCourse: "algebra",
    currentDocId: "11_lec",
    currentDocOrder: 11,
    maxToolOutputChars: LIMIT,
    maxTotalToolOutputChars: total,
  });
  const read = async (args: Record<string, string>) => {
    const { output } = await runner.execute(
      "read_document",
      JSON.stringify({ course: "algebra", doc_id: "11_lec", ...args }),
    );
    return output;
  };
  return { read };
}

const many = (n: number, size: number): Block[] =>
  Array.from({ length: n }, (_, i) => ({
    anchor: `thm:lec11:t${i}`,
    section: i < n / 2 ? "sec:a" : "sec:b",
    text: `Формулировка ${i}. `.padEnd(size, "x"),
  }));

test("a long document comes as its table of contents: every block listed, nothing cut", async () => {
  type Outline = { how_to_read: string; sections: { id: string }[] };
  const { read } = await setup(many(55, 500));
  const output = await read({});
  expect(output.length).toBeLessThan(LIMIT);
  const toc = JSON.parse(output) as Outline;
  expect(output).not.toContain("statement_tex");
  expect(output).not.toContain("block:000");
  expect(toc.how_to_read).toContain("section_id");
  expect(toc.how_to_read).toContain("/algebra/11_lec#");
  expect(toc.sections.map((s) => s.id)).toEqual(["sec:a", "sec:b"]);
  for (let i = 0; i < 55; i++) {
    expect(output).toContain(`thm:lec11:t${i}`);
  }
});

test("a short document comes whole, past the old 30-block cap", async () => {
  type Document = { blocks: Shown[]; sections?: unknown };
  const { read } = await setup(many(35, 60));
  const doc = JSON.parse(await read({})) as Document;
  expect(doc.blocks).toHaveLength(35);
  expect(doc.blocks[34]?.statement_tex).toContain("Формулировка 34");
  expect(doc.sections).toBeUndefined();
});

test("a section too long for one result gives whole blocks and names the rest", async () => {
  const { read } = await setup(many(40, 590));
  const output = await read({ section_id: "sec:a" });
  expect(output.length).toBeLessThanOrEqual(LIMIT);
  const section = JSON.parse(output) as Section;
  const shown: string[] = section.blocks.map((b) => b.anchor_id);
  const omitted: string[] = section.omitted.map((b) => b.anchor_id);
  expect(shown.length).toBeGreaterThan(0);
  expect(omitted.length).toBeGreaterThan(0);
  expect([...shown, ...omitted]).toEqual(Array.from({ length: 20 }, (_, i) => `thm:lec11:t${i}`));
  for (const b of section.blocks) {
    expect(b.statement_tex.endsWith("x")).toBe(true);
  }
});

test("a huge section stays within the result: names while they fit, then only a count", async () => {
  const { read } = await setup(many(1200, 590));
  const output = await read({ section_id: "sec:a" });
  expect(output.length).toBeLessThanOrEqual(LIMIT);
  const section = JSON.parse(output) as Section;
  expect(section.omitted.length).toBeGreaterThan(0);
  expect(section.more_omitted).toBeGreaterThan(0);
  expect(section.blocks.length + section.omitted.length + section.more_omitted).toBe(600);
});

test("late in a turn the result fits what is left of the budget instead of being cut mid-JSON", async () => {
  // The table of contents is about 2,600 characters: after it only about 1,400 are left.
  const total = 4000;
  const { read } = await setup(many(55, 500), total);
  const first = await read({});
  expect(() => JSON.parse(first) as unknown).not.toThrow();
  expect(first.length).toBeGreaterThan(total - first.length);
  // The cached copy no longer fits: the same call is made again for the budget that is left.
  const again = await read({});
  expect(again.length).toBeLessThanOrEqual(total - first.length);
  expect(() => JSON.parse(again) as unknown).not.toThrow();
});
