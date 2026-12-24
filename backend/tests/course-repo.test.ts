import { expect, test } from "bun:test";

import {
  type BlockScope,
  doesCourseContextExist,
  findVectorizedBlocksByIds,
  readDocumentBody,
  readDocumentWithIntro,
} from "../src/course-repo";
import { TrackedD1 } from "../src/db";
import { SqliteD1Shim } from "./support/d1";

/** Course sizes close to production. D1 keeps no sqlite_stat1, so the planner guesses selectivity. */
function seed(): SqliteD1Shim {
  const shim = new SqliteD1Shim();
  const insert = shim.sqlite.query(`INSERT INTO course_blocks
    (id, course, doc_kind, doc_id, block_kind, anchor_id, title, statement_tex, content_hash,
     vectorized, updated_at)
    VALUES (?, ?, ?, 'doc', ?, ?, '', '', ?, ?, 0)`);
  for (const [course, size] of [
    ["matan", 1396],
    ["algebra", 1362],
    ["aiya", 535],
  ] as const) {
    for (let i = 0; i < size; i += 1) {
      const kind = i % 3 === 0 ? "definition" : "theorem";
      insert.run(
        `${course}${i}`,
        course,
        i % 2 === 0 ? "prep" : "lecture",
        kind,
        `a${i}`,
        `h${i}`,
        i % 5 === 0 ? 0 : 1,
      );
    }
  }
  return shim;
}

const scope = (
  course: string,
  docKind: null | string = null,
  blockKind: null | string = null,
): BlockScope => ({ course, docKind, blockKind });

const ids = ["matan1", "matan2", "matan3", "matan5", "matan6", "algebra1", "missing", "matan1"];

test("vectorized blocks are looked up by id, not by scanning the course", async () => {
  const shim = seed();
  let plan: string[] = [];
  const explaining = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => {
        plan = shim.explainQueryPlan(sql, ...binds);
        return shim.prepare(sql).bind(...binds);
      },
    }),
  };
  const db = new TrackedD1(explaining as unknown as D1Database);
  await findVectorizedBlocksByIds(db, ids, scope("matan", "lecture", "theorem"));
  expect(plan.some((detail) => detail.includes("sqlite_autoindex_course_blocks_1"))).toBe(true);
  expect(plan.some((detail) => detail.includes("idx_course_blocks_"))).toBe(false);
});

test("the id lookup keeps the course, document and block filters", async () => {
  const db = new TrackedD1(seed().asD1());
  const sorted = async (filter: BlockScope) =>
    (await findVectorizedBlocksByIds(db, ids, filter))
      .map((row) => row.id)
      .toSorted((a, b) => a.localeCompare(b));
  expect(await sorted(scope("matan"))).toEqual(["matan1", "matan2", "matan3", "matan6"]);
  expect(await sorted(scope("all"))).toEqual(["algebra1", "matan1", "matan2", "matan3", "matan6"]);
  expect(await sorted(scope("matan", "lecture"))).toEqual(["matan1", "matan3"]);
  expect(await sorted(scope("matan", null, "theorem"))).toEqual(["matan1", "matan2"]);
  expect(await sorted(scope("algebra", "lecture", "theorem"))).toEqual(["algebra1"]);
  const [row] = await findVectorizedBlocksByIds(db, ["matan1"], scope("matan"));
  expect(row).toMatchObject({ id: "matan1", course: "matan", content_hash: "h1", anchor_id: "a1" });
});

test("point reads resolve shared document ids in outline order, independent of insertion order", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  shim.sqlite.run(`INSERT INTO course_documents
    (id, course, doc_kind, doc_id, title, outline_json, body_tex, content_hash, updated_at)
    VALUES ('b', 'c', 'prep', 'same', '', '[]', 'later', '', 0),
           ('a', 'c', 'lecture', 'same', '', '[]', 'first', '', 0)`);
  expect(await doesCourseContextExist(db, "c", "same")).toBe(true);
  expect(await doesCourseContextExist(db, "other", "same")).toBe(false);
  expect(await readDocumentBody(db, "c", "same")).toEqual({ body_tex: "first" });
  expect(await readDocumentWithIntro(db, "c", "same")).toMatchObject({
    doc_kind: "lecture",
    introduction: "first",
  });
  expect(await readDocumentBody(db, "c", "absent")).toBeNull();
});
