import { expect, test } from "bun:test";

import type { Tier } from "../../src/types";

import defaults from "../../policy.json";
import { validatePolicy, validatePolicyPatch } from "../../scripts/admin-policy";
import { TrackedD1 } from "../../src/db";
import { admitRunAtomic } from "../../src/quotas/admit";
import { didFinalizeRunAtomically } from "../../src/quotas/finalize";
import { loadPolicy } from "../../src/quotas/policy";
import { SqliteD1Shim } from "../support/d1";

const pricing = {
  inputMicrosPer1M: 1_000_000,
  cachedInputMicrosPer1M: 0,
  cacheWriteMicrosPer1M: 0,
  outputMicrosPer1M: 0,
  minUncertainRoundMicros: 9000,
};
const override = {
  model: "custom-model",
  effort: "medium",
  connection: "secondary",
  topicToolMode: "auto" as const,
  pricingVersion: 1,
  pricing,
};
const routes = { high: { extended: override } };
const env = {
  LLM_PROVIDER: "openai",
  LLM_CONNECTIONS: JSON.stringify({
    secondary: { baseUrl: "https://secondary.example/v1", apiKey: "test-key" },
  }),
};

test("policy accepts a new model with configured rates and can remove its override", () => {
  expect(() => {
    validatePolicyPatch({ routes });
  }).not.toThrow();
  expect(() => {
    validatePolicyPatch({ routes: { high: { extended: null } } });
  }).not.toThrow();
  expect(() => {
    validatePolicy({ ...defaults, routes });
  }).not.toThrow();
  expect(() => {
    validatePolicy({
      ...defaults,
      routes: {
        high: { extended: { model: override.model, effort: "medium", pricingVersion: 1 } },
      },
    });
  }).toThrow("Missing pricing");
});

test("the selected tier uses its high route and settles at its original tariff after a policy change", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const policy = await loadPolicy(db);
  policy.routes = structuredClone(routes);
  policy.buckets.high.limits.extended = 1;
  const now = 1_800_000_000_000;
  const ask = async (tier: Tier, telegramId: number, requestId: string) =>
    await admitRunAtomic(db, policy, {
      env,
      axes: {
        tier,
        telegramId,
        browserId: `browser-${telegramId}`,
        ipAddress: "",
        fingerprint: "",
      },
      clientRequestId: requestId,
      payloadHash: requestId,
      threadId: null,
      questionText: "Hello",
      quote: null,
      course: "",
      docId: "",
      nowMs: now,
    });
  const routed = await ask("extended", 1, "custom");
  if (routed.kind !== "admitted") {
    throw new Error(`Unexpected ${routed.kind}`);
  }
  expect(routed.bucket).toBe("high");
  expect(routed.route).toMatchObject({
    model: "custom-model",
    effort: "medium",
    connection: "secondary",
  });
  expect(routed.preparedContext.provenance.provider).not.toBe("openai");
  expect(routed.preparedContext.provenance.provider).not.toContain("secondary.example");

  expect(await ask("student", 2, "standard")).toMatchObject({
    kind: "admitted",
    bucket: "high",
    route: { model: defaults.buckets.high.model },
  });

  delete policy.routes;
  await didFinalizeRunAtomically(db, {
    runId: routed.runId,
    nowMs: now + 1,
    finalStatus: "incomplete",
    messageStatus: "incomplete",
    actualCostMicros: 0,
    isCostUncertain: true,
  });
  expect(
    shim.sqlite.query("SELECT actual_cost_micros FROM usage_runs WHERE id = ?").get(routed.runId),
  ).toEqual({ actual_cost_micros: 9000 });

  expect(await ask("extended", 1, "fallback")).toMatchObject({
    kind: "admitted",
    bucket: "low",
    route: { model: defaults.buckets.low.model },
  });
});

test("priority bucket policy requires unique non-reserved ids and assigned-tier limits", () => {
  const priority = { ...override, id: "premium", limits: { extended: 3 } };
  expect(() => {
    validatePolicyPatch({ priorityBuckets: [priority] });
  }).not.toThrow();
  expect(() => {
    validatePolicy({ ...defaults, priorityBuckets: [priority] });
  }).not.toThrow();
  expect(() => {
    validatePolicyPatch({ priorityBuckets: null });
  }).not.toThrow();
  expect(() => {
    validatePolicyPatch({ priorityBuckets: [priority, priority] });
  }).toThrow("duplicate");
  expect(() => {
    validatePolicyPatch({ priorityBuckets: [{ ...priority, id: "high" }] });
  }).toThrow("bucket name");
  expect(() => {
    validatePolicyPatch({ priorityBuckets: [{ ...priority, limits: { guest: 2 } }] });
  }).toThrow("guest");
});

test("a policy patch can delete a field the schema no longer knows", () => {
  expect(() => {
    validatePolicyPatch({ tiers: null });
  }).not.toThrow();
  expect(() => {
    validatePolicyPatch({ tiers: {} });
  }).toThrow("Unknown policy field policy.tiers");
  expect(() => {
    validatePolicyPatch({ budgets: null });
  }).not.toThrow();
  const { budgets: _removed, ...withoutBudgets } = defaults;
  expect(() => {
    validatePolicy(withoutBudgets as typeof defaults);
  }).toThrow("Missing policy field policy.budgets");
});
