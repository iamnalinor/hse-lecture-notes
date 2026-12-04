import { expect, test } from "bun:test";

import type { Env } from "../src/types";

import { buildSystemPrompt } from "../src/chat/page-context";
import { validateQuoteAgainstCourse } from "../src/chat/quote-validation";
import { AgentToolRunner } from "../src/chat/tools";
import { TrackedD1 } from "../src/db";
import { tokenizeAndStem } from "../src/stemmer";
import { SqliteD1Shim } from "./d1-shim";

function seedLegal() {
  const shim = new SqliteD1Shim();
  const body =
    "## VIII. Ликвидация академических задолженностей {#sec_14}\n\n" +
    '::: {.clause #p_156 number="156"}\nСтудент имеет право на две пересдачи академической задолженности; вторая пересдача принимается комиссией.\n:::';

  shim.sqlite
    .query(
      `INSERT INTO course_documents (id, course, doc_kind, doc_id, order_index, title, date, outline_json, body_tex, content_hash, updated_at) VALUES
       ('legal:legal:popatkus', 'legal', 'legal', 'popatkus', 1, 'ПОПАТКУС', '2026-04-28', ?, ?, 'h1', 1),
       ('legal:legal:withdrawal', 'legal', 'legal', 'withdrawal', 4, 'Порядок отчисления', '2024-02-13', '[]', '', 'h2', 1)`,
    )
    .run(
      JSON.stringify([
        { id: "sec_14", title: "VIII. Ликвидация академических задолженностей", level: 2 },
      ]),
      body,
    );

  const statement =
    "Студент имеет право на две пересдачи академической задолженности; вторая пересдача принимается комиссией.";
  const lemmas = tokenizeAndStem(`П. 156 ПОПАТКУС пересдача комиссия ${statement}`).join(" ");
  shim.sqlite
    .query(
      `INSERT INTO course_blocks (id, course, doc_kind, doc_id, doc_order, block_order, block_kind, anchor_id, section_id, title, statement_tex, proof_tex, lemmas, content_hash, vectorized, updated_at)
       VALUES ('block:p156', 'legal', 'legal', 'popatkus', 1, 1, 'clause', 'p_156', 'sec_14', 'П. 156 · ПОПАТКУС', ?, '', ?, 'hc1', 0, 1)`,
    )
    .run(statement, lemmas);
  shim.sqlite
    .query(
      `INSERT INTO course_blocks_fts (id, course, doc_kind, block_kind, title, statement_tex, proof_tex, lemmas)
       VALUES ('block:p156', 'legal', 'legal', 'clause', 'П. 156 · ПОПАТКУС', ?, '', ?)`,
    )
    .run(statement, lemmas);

  return new TrackedD1(shim as unknown as D1Database);
}

test("search_materials, read_document and read_block resolve legal clauses with exact refs", async () => {
  const db = seedLegal();
  const runner = new AgentToolRunner({
    db,
    env: {},
    currentCourse: "algebra",
    currentDocId: "01_sep03_matrices",
    currentDocOrder: 1,
    maxToolOutputChars: 12_000,
    maxTotalToolOutputChars: 60_000,
  });

  // Alias normalization: "попаткус" -> course "legal"
  const search = await runner.execute(
    "search_materials",
    JSON.stringify({ query: "пересдача комиссия", course: "попаткус" }),
  );
  const searchOut = JSON.parse(search.output) as {
    results: { ref: string; block_kind: string; chronology: string }[];
  };
  expect(searchOut.results[0]?.ref).toBe("/legal/popatkus#p_156");
  expect(searchOut.results[0]?.block_kind).toBe("clause");
  expect(searchOut.results[0]?.chronology).toBe("unspecified");

  // read_document lists all legal documents
  const listRes = await runner.execute("read_document", JSON.stringify({ course: "legal" }));
  const listOut = JSON.parse(listRes.output) as { course: string; documents: string[] };
  expect(listOut.course).toBe("legal");
  expect(listOut.documents.some((line) => line.startsWith("popatkus"))).toBe(true);

  // read_block resolves /legal/popatkus#p_156 directly via anchor_id
  const blockRes = await runner.execute(
    "read_block",
    JSON.stringify({ id: "/legal/popatkus#p_156" }),
  );
  const blockOut = JSON.parse(blockRes.output) as {
    anchor_id: string;
    course: string;
    doc_id: string;
    statement_tex: string;
  };
  expect(blockOut.course).toBe("legal");
  expect(blockOut.doc_id).toBe("popatkus");
  expect(blockOut.anchor_id).toBe("p_156");
  expect(blockOut.statement_tex).toContain("комиссией");
});

test("buildSystemPrompt and quote validation work cleanly on /legal pages", async () => {
  const db = seedLegal();
  const hubPrompt = await buildSystemPrompt(db, "legal", "");
  expect(hubPrompt.outline).toContain("popatkus");
  expect(hubPrompt.outline).toContain("withdrawal");

  const docPrompt = await buildSystemPrompt(db, "legal", "popatkus");
  expect(docPrompt.context).toContain("legal/popatkus");
  expect(docPrompt.context).not.toContain("later_in_course");

  const isValid = await validateQuoteAgainstCourse(db, "legal", "popatkus", {
    label: "Пункт 156",
    blockId: "p_156",
    tex: "вторая пересдача принимается комиссией",
  });
  expect(isValid).toBe(true);
});
