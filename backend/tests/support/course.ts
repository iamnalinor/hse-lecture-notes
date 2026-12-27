import type { Env } from "../../src/types";

import { AgentToolRunner } from "../../src/chat/tools/runner";
import { TrackedD1 } from "../../src/db";
import { tokenizeAndStem } from "../../src/stemmer";
import { SqliteD1Shim } from "./d1";

export type CourseBlock = {
  anchor: string;
  id: string;
  kind: string;
  proof?: string;
  section?: string;
  text: string;
  title?: string;
};

/** The index of one lecture, `/algebra/11_lec`, with the given blocks in order. */
export function seedLecture(
  outline: { id: string; level: number; title: string }[],
  blocks: CourseBlock[],
) {
  const shim = new SqliteD1Shim();
  shim.sqlite
    .query(
      `INSERT INTO course_documents (id, course, doc_kind, doc_id, order_index, title, date, outline_json, body_tex, content_hash, updated_at)
       VALUES ('d', 'algebra', 'lecture', '11_lec', 11, 'Комплексные числа', '2026-11-18', ?, ?, 'h', 1)`,
    )
    .run(JSON.stringify(outline), "Вступление лекции. ".repeat(50));
  for (const [order, b] of blocks.entries()) {
    const title = b.title ?? `${b.kind} (11_lec)`;
    shim.sqlite
      .query(
        `INSERT INTO course_blocks (id, course, doc_kind, doc_id, doc_order, block_order, block_kind, anchor_id, section_id, title, statement_tex, proof_tex, lemmas, content_hash, vectorized, updated_at)
         VALUES (?, 'algebra', 'lecture', '11_lec', 11, ?, ?, ?, ?, ?, ?, ?, ?, 'h', 0, 1)`,
      )
      .run(
        b.id,
        order,
        b.kind,
        b.anchor,
        b.section ?? "sec:a",
        title,
        b.text,
        b.proof ?? "",
        tokenizeAndStem(`${title} ${b.text}`).join(" "),
      );
  }
  shim.sqlite.run(
    `INSERT INTO course_blocks_fts (rowid, id, course, doc_kind, block_kind, title, statement_tex, proof_tex, lemmas)
     SELECT rowid, id, course, doc_kind, block_kind, title, statement_tex, proof_tex, lemmas FROM course_blocks`,
  );
  /** A fresh turn: `total` characters for all the tool calls and `perCall` for one of them. */
  return (total = 60_000, perCall = 12_000) =>
    new AgentToolRunner({
      env: { DB: shim.asD1() } as Env,
      db: new TrackedD1(shim.asD1()),
      currentCourse: "algebra",
      currentDocId: "11_lec",
      currentDocOrder: 11,
      maxToolOutputChars: perCall,
      maxTotalToolOutputChars: total,
    });
}
