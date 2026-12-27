import { expect, test } from "bun:test";

import type { ToolExecutionContext } from "../../../src/chat/tools/types";

import { searchFts } from "../../../src/chat/tools/search-retrieval";
import { answering } from "../../support/async";

/** A context whose database fails every read with `message`. */
const failingWith = (message: string): ToolExecutionContext =>
  ({
    db: {
      prepare: () => ({ bind: () => "statement" }),
      all: answering(() => {
        throw new Error(message);
      }),
    },
  }) as unknown as ToolExecutionContext;

const SCOPE = { course: "algebra", docKind: "lecture", blockKind: "" };

test("a missing column is a broken schema and fails the search", async () => {
  const failing = failingWith("D1_ERROR: no such column: b.anchor_id");
  await expect(searchFts(failing, "предел", SCOPE)).rejects.toThrow("no such column");
});

test("a query FTS5 cannot parse yields no rows", async () => {
  const failing = failingWith('D1_ERROR: fts5: syntax error near "("');
  expect(await searchFts(failing, "предел (", SCOPE)).toEqual([]);
});

test("an FTS5 storage error is not an empty match", async () => {
  const failing = failingWith("D1_ERROR: fts5: database disk image is malformed");
  await expect(searchFts(failing, "предел", SCOPE)).rejects.toThrow("database disk image");
});

test("a valid search without hits returns an empty list", async () => {
  const { seedLecture } = await import("../../support/course");
  const runner = seedLecture([], [])();
  const result = await runner.execute(
    "search_materials",
    JSON.stringify({ query: "предел", block_kind: "problem" }),
  );
  expect(JSON.parse(result.output)).toMatchObject({ results: [] });
});
