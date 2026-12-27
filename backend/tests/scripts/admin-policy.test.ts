import { expect, test } from "bun:test";

import defaults from "../../policy.json";
import {
  applyPolicyPatch,
  mergePatch,
  MINIMUMS,
  validatePolicy,
  validatePolicyPatch,
} from "../../scripts/admin-policy";
import { defined } from "../../src/defined";
import { SqliteD1Shim } from "../support/d1";

test("policy accepts published routes and rejects invalid counters, ratios and rate cards", () => {
  expect(() => {
    validatePolicy(defaults);
  }).not.toThrow();
  for (const mutate of [
    (p: typeof defaults) => {
      Object.assign(p.buckets.high, { model: "unknown" });
    },
    (p: typeof defaults) => {
      Object.assign(p.buckets.low, { pricingVersion: 42 });
    },
    (p: typeof defaults) => {
      Object.assign(p.buckets.high.limits, { student: 2.5 });
    },
    (p: typeof defaults) => {
      Object.assign(p.budgets, { weeklyWarnRatio: 1.01 });
    },
  ]) {
    const policy = structuredClone(defaults);
    mutate(policy);
    expect(() => {
      validatePolicy(policy);
    }).toThrow();
  }
});

test("a value too small for the service to work is refused, a zero that turns a limit off is not", () => {
  for (const [name, minimum] of Object.entries(MINIMUMS)) {
    expect(() => {
      validatePolicy({ ...defaults, [name]: minimum - 1 });
    }).toThrow(name);
  }
  // The stale timeout also has to outlast the run: its floor is checked with a one-second run.
  expect(() => {
    validatePolicy({ ...defaults, maxRunDurationMs: 1000, staleRunTimeoutMs: 1001 });
  }).not.toThrow();
  const alone = Object.keys(MINIMUMS).filter((field) => field !== "staleRunTimeoutMs");
  for (const name of alone) {
    expect(() => {
      validatePolicy({ ...defaults, [name]: MINIMUMS[name] ?? 0 });
    }).not.toThrow();
  }
  expect(() => {
    validatePolicy({ ...defaults, maxQuoteChars: 0, rateLimitPerMinute: 0 });
  }).not.toThrow();
});

test("generation may run for 90 seconds with a separate finalization window", () => {
  expect(defaults.maxRunDurationMs).toBe(90_000);
  expect(defaults.staleRunTimeoutMs).toBe(105_000);
  expect(() => {
    validatePolicy({ ...defaults, staleRunTimeoutMs: 75_000 });
  }).toThrow();
});

test("existing installations update only the old timeout defaults", async () => {
  const sql = await Bun.file(
    new URL("../../migrations/0003_run_timeouts.sql", import.meta.url),
  ).text();
  const db = new SqliteD1Shim();
  const change = db.sqlite.query("UPDATE service_config SET value_json=? WHERE key='policy'");
  const read = db.sqlite.query<{ value_json: string }, []>(
    "SELECT value_json FROM service_config WHERE key='policy'",
  );
  for (const [max, stale, nextMax, nextStale] of [
    [60_000, 75_000, 90_000, 105_000],
    [70_000, 85_000, 70_000, 85_000],
  ] as const) {
    const policy = {
      ...defaults,
      maxQuestionChars: 1873,
      maxRunDurationMs: max,
      staleRunTimeoutMs: stale,
    };
    change.run(JSON.stringify(policy));
    db.sqlite.run(sql);
    db.sqlite.run(sql);
    const stored = defined(read.get()).value_json;
    expect(JSON.parse(stored)).toEqual({
      ...policy,
      maxRunDurationMs: nextMax,
      staleRunTimeoutMs: nextStale,
    });
  }
});

test("a stored policy with the retired message limit validates once the field is dropped", () => {
  const stored = { ...defaults, maxHistoryMessages: 15 };
  expect(() => {
    validatePolicy(stored);
  }).toThrow("Unknown policy field policy.maxHistoryMessages");
  expect(applyPolicyPatch(stored, {})).toEqual(defaults);
});

test("a policy patch merges objects, replaces lists and deletes with null", () => {
  const stored = { a: 1, b: { c: 2, d: 3 }, list: [1, 2] };
  expect(mergePatch(stored, { a: null, b: { c: 5, d: null }, e: { f: null }, list: [3] })).toEqual({
    b: { c: 5 },
    e: {},
    list: [3],
  });
});

test("the automatic search is switched by an optional boolean in the policy", () => {
  expect(() => {
    validatePolicyPatch({ autoSearch: true });
  }).not.toThrow();
  expect(() => {
    validatePolicy({ ...defaults, autoSearch: false });
  }).not.toThrow();
  expect(() => {
    validatePolicyPatch({ autoSearch: "yes" });
  }).toThrow();
});

test.each(["maxBodyBytes", "maxHistoryChars", "sessionTtlMs"])(
  "%s must hold a usable request or lifetime",
  (field) => {
    expect(() => {
      validatePolicy({ ...defaults, [field]: 1 });
    }).toThrow(field);
  },
);

test("init-db refuses invalid defaults before invoking Wrangler", () => {
  const result = Bun.spawnSync(
    [
      process.execPath,
      "-e",
      `
    import policy from "./policy.json";
    policy.maxBodyBytes = 0;
    process.argv = ["bun", "admin.ts", "init-db"];
    await import("./scripts/admin.ts");
  `,
    ],
    { env: { PATH: "" } },
  );
  expect(result.exitCode).toBe(1);
  expect(result.stderr.toString()).toContain("policy.maxBodyBytes");
});

test("keeps only the stored allowance lifetime for rollback", () => {
  const exported = { ...defaults, allowanceTtlMs: 120_000 };
  validatePolicyPatch(exported);
  expect(applyPolicyPatch(defaults, exported)).not.toHaveProperty("allowanceTtlMs");
  const expected = { ...defaults, allowanceTtlMs: 1_800_000 };
  const stored = { ...expected, maxHistoryMessages: 5 };
  for (const patch of [exported, {}, { allowanceTtlMs: null }]) {
    expect(applyPolicyPatch(stored, patch)).toEqual(expected);
  }
  expect(() => {
    validatePolicyPatch({ allowanceTtlMs: 1, typo: true });
  }).toThrow("typo");
});

test("prepares new and patched policies for the previous Worker's allowance calculation", async () => {
  const sql = await Bun.file(
    new URL("../../scripts/rollback-allowance.sql", import.meta.url),
  ).text();
  const db = new SqliteD1Shim();
  const change = db.sqlite.query("UPDATE service_config SET value_json=? WHERE key='policy'");
  const read = db.sqlite.query<{ value_json: string }, []>(
    "SELECT value_json FROM service_config WHERE key='policy'",
  );
  for (const policy of [
    defaults,
    applyPolicyPatch(defaults, { maxQuestionChars: 1873 }),
    { ...defaults, allowanceTtlMs: 120_000 },
  ]) {
    change.run(JSON.stringify(policy));
    db.sqlite.run(sql);
    db.sqlite.run(sql);
    const stored = JSON.parse(defined(read.get()).value_json) as { allowanceTtlMs: number };
    const ttl = "allowanceTtlMs" in policy ? policy.allowanceTtlMs : 1_800_000;
    expect(stored).toEqual({ ...policy, allowanceTtlMs: ttl });
    expect(1000 + stored.allowanceTtlMs).toBe(1000 + ttl);
    expect(stored.allowanceTtlMs / 1000).toBe(ttl / 1000);
  }
});
