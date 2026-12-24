import { expect, test } from "bun:test";

import type { Env } from "../../../src/types";

import { AgentToolRunner } from "../../../src/chat/tools/runner";
import { TrackedD1 } from "../../../src/db";
import { SqliteD1Shim } from "../../support/d1";

function seed(maxToolOutputChars = 12_000) {
  const shim = new SqliteD1Shim();
  const block = (id: string, kind: string, title: string, order: number) =>
    shim.sqlite
      .query(
        `INSERT INTO course_blocks (id, course, doc_kind, doc_id, doc_order, block_order, block_kind, anchor_id, section_id, title, statement_tex, proof_tex, lemmas, content_hash, vectorized, updated_at)
         VALUES (?, 'algebra', 'lecture', '11_lec', 11, ?, ?, ?, 'sec', ?, 'Текст.', 'Доказательство.', '', 'h', 0, 1)`,
      )
      .run(`block:${id}`, order, kind, id, title);
  const ref = (from: string, to: string) =>
    shim.sqlite
      .query("INSERT INTO block_references (from_block_id, to_block_id) VALUES (?, ?)")
      .run(`block:${from}`, `block:${to}`);
  shim.sqlite
    .query(
      `INSERT INTO course_documents (id, course, doc_kind, doc_id, order_index, title, date, outline_json, body_tex, content_hash, updated_at) VALUES
       ('a', 'algebra', 'lecture', '01_sep03_matrices', 1, 'Матрицы', '2026-09-03', '[]', '', 'h', 1),
       ('b', 'algebra', 'lecture', '11_lec', 11, 'Комплексные числа', '2026-11-18', '[]', '', 'h', 1)`,
    )
    .run();
  block("thm:moivre", "theorem", "формула Муавра", 0);
  // Eight blocks cite the theorem; block i is itself cited i times, so the popular ones are 7, 6, 5, 4, 3.
  for (let i = 0; i < 8; i++) {
    block(`ex:${i}`, "example", i === 7 ? "example (11_lec)" : `пример ${i}`, i + 1);
    ref(`ex:${i}`, "thm:moivre");
    for (let j = 0; j < i; j++) {
      block(`rem:${i}-${j}`, "remark", `замечание ${i}-${j}`, 100 + i * 10 + j);
      ref(`rem:${i}-${j}`, `ex:${i}`);
    }
  }
  // An unanchored remark inherits its section's anchor: one ref, two rows.
  const shared = [
    ["a-sec", "section", "О курсе"],
    ["z-rem", "remark", "Формат"],
  ] as const;
  for (const [id, kind, title] of shared) {
    shim.sqlite
      .query(
        `INSERT INTO course_blocks (id, course, doc_kind, doc_id, doc_order, block_order, block_kind, anchor_id, section_id, title, statement_tex, proof_tex, lemmas, content_hash, vectorized, updated_at)
         VALUES (?, 'algebra', 'lecture', '11_lec', 11, 300, ?, 'о-курсе', 'о-курсе', ?, ?, '', '', 'h', 0, 1)`,
      )
      .run(`block:${id}`, kind, title, `${title}: текст.`);
  }
  shim.sqlite
    .query(
      `INSERT INTO course_blocks (id, course, doc_kind, doc_id, doc_order, block_order, block_kind, anchor_id, section_id, title, statement_tex, proof_tex, lemmas, content_hash, vectorized, updated_at)
       VALUES ('block:lines', 'extra/vvpi', 'lecture', '04_dec16_seminar', 4, 0, 'remark', 'rem:lec04:lines', 'sec', 'Красные линии', 'Текст.', '', '', 'h', 0, 1)`,
    )
    .run();
  const runner = new AgentToolRunner({
    env: { DB: shim.asD1() } as Env,
    db: new TrackedD1(shim.asD1()),
    currentCourse: "algebra",
    currentDocId: "11_lec",
    currentDocOrder: 11,
    maxToolOutputChars,
    maxTotalToolOutputChars: 60_000,
  });
  return runner;
}

test("read_block keeps valid JSON and its citation when metadata exceeds the budget", async () => {
  const runner = seed(150);
  const { output } = await runner.execute(
    "read_block",
    JSON.stringify({ id: "/algebra/11_lec#thm:moivre" }),
  );
  expect(output.length).toBeLessThanOrEqual(150);
  expect(JSON.parse(output)).toMatchObject({
    anchor_id: "thm:moivre",
    course: "algebra",
    doc_id: "11_lec",
    truncated: true,
  });
});

test("read_block lists the five most cited incoming blocks, by ref, and how many there are", async () => {
  const runner = seed();
  const { output } = await runner.execute(
    "read_block",
    JSON.stringify({ id: "/algebra/11_lec#thm:moivre" }),
  );
  const block = JSON.parse(output) as {
    incoming_total: number;
    incoming_refs: ({ ref: string } & Record<string, unknown>)[];
  };
  expect(block.incoming_total).toBe(8);
  expect(block.incoming_refs.map((r) => r.ref)).toEqual(
    [7, 6, 5, 4, 3].map((i) => `/algebra/11_lec#ex:${i}`),
  );
  expect(block.incoming_refs[0]).not.toHaveProperty("title");
  expect(block.incoming_refs[1]).toEqual({
    ref: "/algebra/11_lec#ex:6",
    block_kind: "example",
    title: "пример 6",
  });
  expect(output).not.toContain("block:");
});

test("the course catalog is one line per document", async () => {
  const runner = seed();
  const { output } = await runner.execute("read_document", JSON.stringify({ course: "algebra" }));
  expect(JSON.parse(output)).toEqual({
    course: "algebra",
    documents: [
      "01_sep03_matrices · lecture · 2026-09-03 · Матрицы",
      "11_lec · lecture · 2026-11-18 · Комплексные числа",
    ],
  });
});

test("a ref shared by a section and its unanchored block reads the block", async () => {
  const runner = seed();
  const { output } = await runner.execute(
    "read_block",
    JSON.stringify({ id: "/algebra/11_lec#о-курсе" }),
  );
  expect(JSON.parse(output)).toMatchObject({ block_kind: "remark" });
});

test("read_block resolves the ref of a note outside the course catalog", async () => {
  const { output } = await seed().execute(
    "read_block",
    JSON.stringify({ id: "/extra/vvpi/04_dec16_seminar#rem:lec04:lines" }),
  );
  expect(JSON.parse(output)).toMatchObject({ anchor_id: "rem:lec04:lines", course: "extra/vvpi" });
});
