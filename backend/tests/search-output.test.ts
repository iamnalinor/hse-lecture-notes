import { expect, test } from "bun:test";
import { AgentToolRunner } from "../src/chat/tools";
import { TrackedD1 } from "../src/db";
import { tokenizeAndStem } from "../src/stemmer";
import type { Env } from "../src/types";
import { SqliteD1Shim } from "./d1-shim";

type Row = {
  anchor: string;
  kind: string;
  title: string;
  text: string;
  hash?: string;
  confirmed?: boolean;
};

/** One lecture whose every block mentions «индукция», so all of them match the query. */
async function search(
  rows: Row[],
  matches?: Array<{ id: string; metadata?: { content_hash: string } }>,
) {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  rows.forEach((r, i) =>
    shim.sqlite
      .query(
        `INSERT INTO course_blocks (id, course, doc_kind, doc_id, doc_order, block_order, block_kind, anchor_id, section_id, title, statement_tex, proof_tex, lemmas, content_hash, vectorized, updated_at)
         VALUES (?, 'discrete', 'lecture', '04_induction', 4, ?, ?, ?, 'sec', ?, ?, '', ?, ?, ?, 1)`,
      )
      .run(
        `block:${i}`,
        i,
        r.kind,
        r.anchor,
        r.title,
        r.text,
        tokenizeAndStem(`${r.title} ${r.text}`).join(" "),
        r.hash ?? "h",
        Number(r.confirmed ?? false),
      ),
  );
  shim.sqlite
    .query(
      "INSERT INTO course_blocks_fts (id, course, doc_kind, block_kind, title, statement_tex, proof_tex, lemmas) SELECT id, course, doc_kind, block_kind, title, statement_tex, proof_tex, lemmas FROM course_blocks",
    )
    .run();
  const runner = new AgentToolRunner({
    env: {
      DB: shim.asD1(),
      ...(matches && {
        AI: { run: async () => ({ data: [[0.1]] }) },
        VECTORIZE: { query: async () => ({ matches }) },
      }),
    } as Env,
    db,
    currentCourse: "discrete",
    currentDocId: "04_induction",
    currentDocOrder: 4,
    maxToolOutputChars: 12_000,
    maxTotalToolOutputChars: 60_000,
  });
  const { output, step } = await runner.execute(
    "search_materials",
    JSON.stringify({ query: "индукция" }),
  );
  return { ...(JSON.parse(output) as { results: Array<Record<string, string>> }), step };
}

const long = (title: string) => `${title}: индукция. `.padEnd(900, "текст ");

test("service sections are left out and at most two sections come, with short snippets", async () => {
  const { results } = await search([
    { anchor: "контекст", kind: "section", title: "Контекст", text: long("Контекст") },
    {
      anchor: "после-прочтения-ты-сможешь",
      kind: "section",
      title: "После прочтения ты сможешь",
      text: long("После прочтения"),
    },
    ...[1, 2, 3, 4].map((i) => ({
      anchor: `sec:lec04:s${i}`,
      kind: "section",
      title: `Раздел ${i}`,
      text: long(`Раздел ${i}`),
    })),
    {
      anchor: "thm:lec04:pmi",
      kind: "theorem",
      title: "Принцип индукции",
      text: "Индукция работает.",
    },
  ]);
  const titles = results.map((r) => r["title"]);
  expect(titles).not.toContain("Контекст");
  expect(titles).not.toContain("После прочтения ты сможешь");
  expect(results.filter((r) => r["block_kind"] === "section")).toHaveLength(2);
  expect(titles).toContain("Принцип индукции");
  for (const r of results.filter((r) => r["block_kind"] === "section"))
    expect(Array.from(r["snippet"]!).length).toBeLessThanOrEqual(201);
});

test("a hit names its place by one ref, the address for read_block and for links", async () => {
  const { results } = await search([
    {
      anchor: "thm:lec04:pmi",
      kind: "theorem",
      title: "Принцип индукции",
      text: "Индукция работает.",
    },
  ]);
  expect(results[0]).toMatchObject({
    ref: "/discrete/04_induction#thm:lec04:pmi",
    block_kind: "theorem",
    title: "Принцип индукции",
  });
  for (const key of ["id", "anchor_id", "course", "doc_id", "doc_kind"])
    expect(results[0]).not.toHaveProperty(key);
});

test("a placeholder title stays out of the output; the step shows the kind and the lecture", async () => {
  const { results, step } = await search([
    {
      anchor: "prob:lec04:p1",
      kind: "problem",
      title: "problem (04_induction)",
      text: "Докажите индукцией.",
    },
  ]);
  expect(results[0]).not.toHaveProperty("title");
  expect(step.res).toEqual(["Задача, лекция 4"]);
});

test("semantic search ignores stale and unconfirmed vectors while retaining full-text matches", async () => {
  const { results } = await search(
    [
      {
        anchor: "stale",
        kind: "example",
        title: "Задача 1",
        text: "Делимость",
        hash: "new",
        confirmed: true,
      },
      { anchor: "waiting", kind: "example", title: "Задача 2", text: "Индукция", hash: "new" },
      { anchor: "waiting-only", kind: "example", title: "Задача 3", text: "Чётность", hash: "new" },
      {
        anchor: "current",
        kind: "example",
        title: "Задача 4",
        text: "Рекурсия",
        hash: "new",
        confirmed: true,
      },
      {
        anchor: "legacy",
        kind: "example",
        title: "Задача 5",
        text: "Порядок",
        hash: "new",
        confirmed: true,
      },
    ],
    [
      { id: "block:0", metadata: { content_hash: "old" } },
      { id: "block:1", metadata: { content_hash: "old" } },
      { id: "block:2", metadata: { content_hash: "new" } },
      { id: "block:3", metadata: { content_hash: "new" } },
      { id: "block:4" },
    ],
  );
  expect(results.map((row) => row["ref"])).toEqual([
    "/discrete/04_induction#waiting",
    "/discrete/04_induction#current",
  ]);
});
