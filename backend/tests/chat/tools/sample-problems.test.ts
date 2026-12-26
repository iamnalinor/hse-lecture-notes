import { expect, test } from "bun:test";

import type { Bank } from "../../../src/chat/tools/problem-bank";

import policy from "../../../policy.json";
import { AgentToolRunner } from "../../../src/chat/tools/runner";
import {
  bankHtmlToTex,
  BANKS,
  parseSampleArgs,
  runSampleProblems,
  sampleFromBank,
} from "../../../src/chat/tools/sample-problems";
import { TrackedD1 } from "../../../src/db";
import { defined } from "../../../src/defined";
import { answering } from "../../support/async";
import { SqliteD1Shim } from "../../support/d1";

const bank: Bank = {
  ticket: [
    { kind: "limits", title: "Пределы", count: 1 },
    { kind: "rules", title: "Производные", count: 2 },
  ],
  questions: [
    {
      id: "l1",
      kind: "limits",
      topic: "lim",
      text: '<p>Найдите <span class="math inline">\\lim x</span>.</p>',
      answer: "<p>0</p>",
    },
    { id: "l2", kind: "limits", topic: "lim", text: "<p>Второй</p>", refs: ["prob:kr2:x"] },
    { id: "r1", kind: "rules", topic: "der", text: "<p>r1</p>" },
    { id: "r2", kind: "rules", topic: "der", text: "<p>r2</p>" },
    { id: "r3", kind: "rules", topic: "der", text: "<p>r3</p>" },
  ],
};
const args = (extra: Record<string, unknown>) => {
  const parsed = parseSampleArgs({ course: "calculus", prep_id: "kr2", ...extra });
  if ("error" in parsed) {
    throw new Error(parsed.error);
  }
  return parsed;
};

const problemsOf = (out: ReturnType<typeof sampleFromBank>) =>
  "problems" in out ? (out.problems ?? []) : [];

type Sample = { problems: { refs: string[] }[] };

test("converts bank HTML to TeX text", () => {
  expect(
    bankHtmlToTex(
      '<p>Пусть <span class="math inline">a &lt; b</span>,\nтогда</p><p><span class="math display">x^2</span></p>',
    ),
  ).toBe("Пусть $a < b$, тогда\n\n$$x^2$$");
});

test("a variant takes the ticket's count of each kind", () => {
  const out = sampleFromBank(bank, args({ mode: "variant" }), () => 0);
  expect(problemsOf(out).map((p) => p.kind)).toEqual(["limits", "rules", "rules"]);
});

test("a variant takes different topics while the bank has them, and never a question twice", () => {
  const question = (id: string, kind: string, topic: string) => ({ id, kind, topic, text: id });
  const mixed: Bank = {
    ticket: [
      { kind: "a", title: "А", count: 2 },
      { kind: "b", title: "Б", count: 1 },
      { kind: "a", title: "А", count: 2 },
    ],
    questions: [
      ...["a1", "a2", "a3"].map((id) => question(id, "a", "big")),
      question("a4", "a", "small"),
      question("b1", "b", "big"),
      question("b2", "b", "other"),
    ],
  };
  for (const value of [0, 0.3, 0.6, 0.99]) {
    const ids = problemsOf(sampleFromBank(mixed, args({ mode: "variant" }), () => value)).map(
      (p) => p.id,
    );
    expect(ids.slice(0, 2)).toContain("a4");
    expect(ids[2]).toBe("b2");
    expect(new Set(ids).size).toBe(5);
  }
});

const long = (id: string) => ({
  id,
  kind: "rules",
  text: `<p>${id}</p>`,
  answer: "<p>0</p>",
  solution: `<p>${"Шаг. ".repeat(500)}</p>`,
});

test("keeps a whole variant within the output limit and gives walkthroughs by id", async () => {
  const exam: Bank = {
    ticket: [{ kind: "rules", title: "Производные", count: 8 }],
    questions: Array.from({ length: 8 }, (_, index) => long(`q${String(index)}`)),
  };
  const fetcher = answering(() => Response.json(exam)) as unknown as typeof fetch;
  const call = { course: "calculus", prep_id: "kr2" };
  const variant = await runSampleProblems({ ...call, mode: "variant" }, fetcher);
  expect(variant.output.length).toBeLessThan(policy.maxToolOutputChars);
  expect((JSON.parse(variant.output) as Sample).problems).toHaveLength(8);
  expect(variant.output).toContain('"has_solution":true');

  const byId = await runSampleProblems(
    { ...call, kind: "nope", ids: ["nope", "q2", "q2", "q5", "q6", "q7"] },
    fetcher,
  );
  expect(byId.output.length).toBeLessThan(policy.maxToolOutputChars);
  expect(
    (JSON.parse(byId.output) as { problems: { id: string }[] }).problems.map((p) => p.id),
  ).toEqual(["q2", "q5", "q6"]);
  expect(byId.output).toContain("Шаг. Шаг.");
  expect(JSON.parse(byId.output)).toMatchObject({
    ids_left_out: [
      { id: "nope", reason: "unknown" },
      { id: "q7", reason: "limit" },
    ],
  });
  expect(sampleFromBank(exam, args({ ids: ["nope"] }))).toHaveProperty("error");
});

test("lists exactly the banks of the repository", async () => {
  const root = Bun.fileURLToPath(new URL("../../../../content/prep/", import.meta.url));
  const files = await Array.fromAsync(new Bun.Glob("*/*-bank.yaml").scan({ cwd: root }));
  const listed = Object.entries(BANKS).flatMap(([course, ids]) =>
    ids.map((id) => `${course}/${id}-bank.yaml`),
  );
  expect(new Set(files)).toEqual(new Set(listed));
});

test("filters by kind and topic, skips given ids, caps count", () => {
  const out = sampleFromBank(bank, args({ kind: "limits", exclude_ids: ["l1"], count: 5 }));
  expect(problemsOf(out).map((p) => p.id)).toEqual(["l2"]);
  expect(problemsOf(out)[0]?.refs).toEqual(["/calculus#prob:kr2:x"]);
  const byTopic = sampleFromBank(bank, args({ topic: "der", count: 2 }));
  expect(problemsOf(byTopic).every((p) => p.topic === "der")).toBe(true);
  expect(args({ count: 99 }).count).toBe(10);
});

test("an unknown kind lists the known ones; an unknown bank is an error", () => {
  expect(sampleFromBank(bank, args({ kind: "nope" }))).toMatchObject({
    kinds: [{ kind: "limits" }, { kind: "rules" }],
  });
  expect(parseSampleArgs({ course: "calculus", prep_id: "kr9" })).toHaveProperty("error");
  // A model sometimes wraps a name in an array; the call still works.
  expect(args({ course: ["calculus"], prep_id: ["kr2"] })).toEqual(args({}));
});

test("reads the published bank.json and reports a failed fetch", async () => {
  const ok = answering(() => Response.json(bank)) as unknown as typeof fetch;
  const res = await runSampleProblems({ course: "calculus", prep_id: "kr2", count: 1 }, ok);
  expect((JSON.parse(res.output) as Sample).problems).toHaveLength(1);
  const down = answering(() => new Response("", { status: 503 })) as unknown as typeof fetch;
  const failed = await runSampleProblems({ course: "calculus", prep_id: "kr2" }, down);
  expect(failed.step.state).toBe("error");
  expect((JSON.parse(failed.output) as { error: string }).error).toContain("HTTP 503");
});

test("a variant picks one alternative of a one_of ticket item", () => {
  const withChoice: Bank = {
    ...bank,
    ticket: [
      {
        one_of: [
          [{ kind: "limits", title: "Пределы", count: 1 }],
          [{ kind: "rules", title: "Производные", count: 2 }],
        ],
      },
    ],
  };
  const first = sampleFromBank(withChoice, args({ mode: "variant" }), () => 0);
  expect(problemsOf(first).map((p) => p.kind)).toEqual(["limits"]);
  const second = sampleFromBank(withChoice, args({ mode: "variant" }), () => 0.9);
  expect(problemsOf(second).map((p) => p.kind)).toEqual(["rules", "rules"]);
});

test("numbers a variant as the site does and skips an alternative without questions", () => {
  const exam: Bank = {
    ticket: [
      { kind: "rules", title: "Производные", count: 2, joint: true },
      {
        one_of: [
          [{ kind: "empty", title: "Нет в банке", count: 1 }],
          [{ kind: "limits", title: "Пределы", count: 2 }],
        ],
      },
    ],
    questions: bank.questions,
  };
  const out = sampleFromBank(exam, args({ mode: "variant" }), () => 0);
  expect(problemsOf(out).map((p) => p.number)).toEqual(["1а", "1б", "2", "3"]);
  const random = sampleFromBank(exam, args({}), () => 0);
  expect(problemsOf(random).every((p) => p.number === undefined)).toBe(true);
});

test("reads the sampled source from the named lecture on home and in another course", async () => {
  const shim = new SqliteD1Shim();
  const put = shim.sqlite.prepare(`
    INSERT INTO course_blocks
      (id, course, doc_kind, doc_id, doc_order, block_order, block_kind, anchor_id, title, statement_tex, content_hash, updated_at)
    VALUES (?, ?, 'lecture', ?, 1, 1, 'theorem', 'thm:shared', ?, 'proof source', 'hash', 0)`);
  put.run("block:a", "algebra", "another", "Wrong lecture");
  put.run("block:b", "algebra", "lec06", "Cramer");
  put.run("block:c", "discrete", "lec06", "Wrong course");
  const published = {
    ticket: [{ kind: "proof", title: "Proof", count: 1 }],
    questions: [
      {
        id: "q",
        kind: "proof",
        text: "Explain Cramer",
        refs: [{ id: "thm:shared", doc: "lec06" }],
      },
    ],
  };
  const sample = await runSampleProblems(
    { course: "algebra", prep_id: "kr1", count: 1 },
    answering(() => Response.json(published)) as unknown as typeof fetch,
  );
  const [ref] = defined((JSON.parse(sample.output) as Sample).problems[0]).refs;
  for (const course of ["", "discrete"]) {
    const runner = new AgentToolRunner({
      env: {},
      db: new TrackedD1(shim.asD1()),
      currentCourse: course,
      currentDocId: "another",
      currentDocOrder: 1,
      maxToolOutputChars: 12_000,
      maxTotalToolOutputChars: 60_000,
    });
    const result = await runner.execute("read_block", JSON.stringify({ id: ref }));
    expect(JSON.parse(result.output)).toMatchObject({
      course: "algebra",
      doc_id: "lec06",
      title: "Cramer",
    });
    const missing = await runner.execute(
      "read_block",
      JSON.stringify({ id: "/algebra/missing#thm:shared" }),
    );
    expect(missing.step.state).toBe("error");
  }
});
