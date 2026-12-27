import { expect, test } from "bun:test";

import { buildPageContext } from "../../../src/chat/page-context";
import { AgentToolRunner } from "../../../src/chat/tools/runner";
import { SEARCH_MATERIALS_TOOL } from "../../../src/chat/tools/search-materials";
import { TrackedD1 } from "../../../src/db";
import { tokenizeAndStem } from "../../../src/stemmer";
import { SqliteD1Shim } from "../../support/d1";

/** Longer than the limit that cuts a statement of a lecture in `read_document`. */
const GRADING = `Оценка = 0,3 · КР-1 + 0,7 · Экзамен\n\n${"| КР-1 | 25 октября | 30 % |\n".repeat(30)}Округление: арифметическое.`;

const SECTIONS = [
  ["about", "О курсе", "Преподаватели: Иванов Иван (лектор)."],
  ["grading", "Оценка", GRADING],
  ["rules", "Как сдавать", "Как считается оценка за КР: по баллам."],
  ["topics", "Содержание", "1. Пределы. Оценка остатка ряда."],
] as const;

function seedSyllabus(): TrackedD1 {
  const shim = new SqliteD1Shim();
  const outline = SECTIONS.map(([id, title]) => ({ id, title, level: 1 }));
  shim.sqlite
    .query(
      `INSERT INTO course_documents (id, course, doc_kind, doc_id, order_index, title, date, outline_json, body_tex, content_hash, updated_at)
       VALUES ('programs:program:calculus', 'programs', 'program', 'calculus', 1, 'Математический анализ: программа учебной дисциплины', NULL, ?, '', 'h', 1)`,
    )
    .run(JSON.stringify(outline));
  for (const [index, [anchor, heading, text]] of SECTIONS.entries()) {
    const title = `Математический анализ: ${heading.toLowerCase()}`;
    const lemmas = tokenizeAndStem(`${title} матан ПУД ${text}`).join(" ");
    shim.sqlite
      .query(
        `INSERT INTO course_blocks (id, course, doc_kind, doc_id, doc_order, block_order, block_kind, anchor_id, section_id, title, statement_tex, proof_tex, lemmas, content_hash, vectorized, updated_at)
         VALUES (?, 'programs', 'program', 'calculus', 1, ?, 'section', ?, ?, ?, ?, '', ?, 'h', 0, 1)`,
      )
      .run(`block:${anchor}`, index, anchor, anchor, title, text, lemmas);
    shim.sqlite
      .query(
        `INSERT INTO course_blocks_fts (id, course, doc_kind, block_kind, title, statement_tex, proof_tex, lemmas)
         VALUES (?, 'programs', 'program', 'section', ?, ?, '', ?)`,
      )
      .run(`block:${anchor}`, title, text, lemmas);
  }
  return new TrackedD1(shim as unknown as D1Database);
}

test("a question about grades from a lecture finds the syllabus and reads it uncut", async () => {
  const runner = new AgentToolRunner({
    db: seedSyllabus(),
    env: {},
    currentCourse: "calculus",
    currentDocId: "01_sep04_limits",
    currentDocOrder: 1,
    maxToolOutputChars: 12_000,
    maxTotalToolOutputChars: 60_000,
  });

  const search = await runner.execute(
    "search_materials",
    JSON.stringify({ query: "матан оценка", course: "ПУД" }),
  );
  const found = JSON.parse(search.output) as { results: { chronology: string; ref: string }[] };
  // Every section matches; the limit on sections of lectures does not apply to syllabi.
  expect(found.results.map((hit) => hit.ref)).toContain("/programs/calculus#grading");
  expect(found.results.length).toBeGreaterThan(2);
  expect(found.results[0]?.chronology).toBe("unspecified");

  const read = await runner.execute(
    "read_document",
    JSON.stringify({ course: "programs", doc_id: "calculus" }),
  );
  const syllabus = JSON.parse(read.output) as {
    blocks: { anchor_id: string; statement_tex: string }[];
  };
  expect(syllabus.blocks.map((block) => block.anchor_id)).toEqual(SECTIONS.map(([id]) => id));
  expect(syllabus.blocks[1]?.statement_tex).toBe(GRADING);
});

test("on a syllabus page the model learns where the syllabus and the course materials are", async () => {
  const db = seedSyllabus();
  const list = await buildPageContext(db, "programs", "");
  expect(list.context).toContain("Программы учебных дисциплин");
  expect(SEARCH_MATERIALS_TOOL.description).toContain("программам учебных дисциплин");
  expect(list.outline).toContain("ПУДЫ (programs)");
  expect(list.outline).toContain("calculus: Математический анализ");

  const page = await buildPageContext(db, "programs", "calculus");
  expect(page.context).toContain("course='programs' и doc_id='calculus'");
  expect(page.context).not.toContain("later_in_course");
});
