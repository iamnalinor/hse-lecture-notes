import { expect, test } from "bun:test";
import { handleAllowance } from "../src/allowance-route";
import { verifyActiveSession } from "../src/auth";
import { verifyAllowanceToken } from "../src/captcha-allowance";
import { resolveChatIdentity } from "../src/chat/chat-identity";
import { mintBrowserToken, signHs256Jwt } from "../src/crypto";
import type { Env } from "../src/types";
import { TrackedD1 } from "../src/db";
import {
  admitRunAtomic,
  evaluateQuotasAndBudgets,
  finalizeRunAtomic,
  loadPolicy,
} from "../src/quotas";
import { SqliteD1Shim } from "./d1-shim";
import { fakeRateLimits } from "./rate-limit-shim";
const now = 1_800_000_000_000;
const secret = "test-tier-signing-secret";

const env = {
  ALLOWANCE_JWT_SECRET: secret,
  BROWSER_TOKEN_SECRET: secret,
  ...fakeRateLimits(),
} as Env;
const sessionClaims = {
  typ: "session_v2",
  tgId: 42,
  tgName: "User",
  browserId: "br",
  iat: now / 1000,
  exp: (now + 60_000) / 1000,
};

test("sessions require a valid signature, matching browser, account claims, and unexpired token", async () => {
  const token = await signHs256Jwt(secret, sessionClaims);
  expect(await verifyActiveSession(env, token, "br", now)).toMatchObject({
    telegramId: 42,
    telegramName: "User",
  });
  expect(await verifyActiveSession(env, token, "other", now)).toBeNull();
  expect(await verifyActiveSession(env, token, "br", now + 60_000)).toBeNull();
  expect(
    await verifyActiveSession(env, await signHs256Jwt("wrong", sessionClaims), "br", now),
  ).toBeNull();
  for (const change of [
    { exp: undefined },
    { tgId: 0 },
    { tgName: null },
    { typ: "session", sid: "s" },
  ]) {
    const invalid = await signHs256Jwt(secret, { ...sessionClaims, ...change });
    expect(await verifyActiveSession(env, invalid, "br", now)).toBeNull();
  }
});

test("the chat accepts a legacy guest allowance until it expires and nothing that carries an account", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const guest = {
    typ: "allowance",
    tier: "guest",
    browserId: "br",
    ip: "",
    fp: "",
    exp: now / 1000 + 60,
  };
  const guestToken = await signHs256Jwt(secret, guest);
  expect(await verifyAllowanceToken(env, db, guestToken, "br", now)).toMatchObject({
    browserId: "br",
    fingerprint: "",
    legacy: { tier: "guest", telegramId: null, maxQuestionChars: null },
  });
  expect(await verifyAllowanceToken(env, db, guestToken, "br", now + 60_000)).toBeNull();
  expect(await verifyAllowanceToken(env, db, guestToken, "other", now)).toBeNull();
  for (const change of [
    { sid: "s", tgId: 42, tier: "student" },
    { tgId: 42 },
    { exp: undefined },
    { maxQuestionChars: 0 },
    { maxQuestionChars: 1.5 },
    { maxQuestionChars: "100" },
    { maxQuestionChars: 50_000 },
  ]) {
    const token = await signHs256Jwt(secret, { ...guest, ...change });
    expect(await verifyAllowanceToken(env, db, token, "br", now)).toBeNull();
  }
});

test("extended has independent configurable high and low allowances", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const policy = await loadPolicy(db);
  Object.assign(policy.buckets.high.limits, { extended: 2 });
  Object.assign(policy.buckets.low.limits, { extended: 3 });
  policy.rateLimitPerMinute = 100;
  const axes = {
    tier: "extended" as const,
    telegramId: 42,
    browserId: "br",
    ipAddress: "ip",
    fingerprint: "",
  };
  for (let i = 0; i < 5; i++) {
    const result = await admitRunAtomic(db, policy, {
      env: {},
      axes,
      clientRequestId: `q${i}`,
      payloadHash: `q${i}`,
      threadId: null,
      questionText: `Q${i}`,
      quote: null,
      course: "",
      docId: "",
      nowMs: now + i * 2000,
    });
    if (result.kind !== "admitted") throw new Error(`Unexpected ${result.kind}`);
    expect(result.bucket).toBe(i < 2 ? "high" : "low");
    expect(result.degraded.active).toBe(i >= 2);
    await finalizeRunAtomic(db, {
      runId: result.runId,
      nowMs: now + i * 2000 + 1,
      finalStatus: "done",
      messageStatus: "done",
      actualCostMicros: 0,
      isCostUncertain: false,
      contentTex: "Answer",
    });
  }
  const blocked = await evaluateQuotasAndBudgets(db, policy, axes, now + 12000);
  expect(blocked.allowed).toBe(false);
  expect(blocked.block?.code).toBe("tier_quota_exceeded");
  expect(shim.sqlite.query("SELECT DISTINCT tier FROM usage_runs").all()).toEqual([
    { tier: "extended" },
  ]);
});

test("manual tier changes apply to an existing session and allowance on their next request", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const browser = await mintBrowserToken(secret);
  const sessionToken = await signHs256Jwt(secret, {
    ...sessionClaims,
    browserId: browser.browserId,
  });
  const issueAllowance = () =>
    handleAllowance(
      env,
      db,
      new Request("https://test.invalid"),
      {
        sessionToken,
        browserToken: browser.browserToken,
        turnstileToken: "ok",
      },
      { nowMs: now, turnstileVerifier: async () => ({ ok: true }) },
    );
  const firstAllowance = await issueAllowance();
  expect(firstAllowance.body.tier).toBe("default");
  // The allowance is not capped by the session: it names a browser, not an account.
  expect(firstAllowance.body.allowanceExpiresAt).toBe(now + 1_800_000);
  const token = String(firstAllowance.body.allowanceToken);
  const allowance = await verifyAllowanceToken(env, db, token, browser.browserId, now);
  if (allowance === null) {
    throw new Error("Missing allowance");
  }
  expect(allowance).toMatchObject({ legacy: null });
  expect(await verifyAllowanceToken(env, db, token, "other", now)).toBeNull();
  for (const tier of ["student", "extended", "default"] as const) {
    shim.sqlite.exec("DELETE FROM telegram_account_tiers");
    if (tier !== "default")
      shim.sqlite
        .query("INSERT INTO telegram_account_tiers(telegram_id,tier,added_at) VALUES (42,?,?)")
        .run(tier, now);
    expect((await issueAllowance()).body.tier).toBe(tier);
    // The same allowance and session: the tier is read from the database when the chat asks.
    expect(await resolveChatIdentity({ env, db, allowance, sessionToken })).toEqual({
      fingerprint: "",
      maxQuestionChars: null,
      telegramId: 42,
      tier,
    });
  }
  // The same allowance is a guest's when the page states no session.
  expect(await resolveChatIdentity({ env, db, allowance, sessionToken: null })).toEqual({
    fingerprint: "",
    maxQuestionChars: null,
    telegramId: null,
    tier: "guest",
  });
});

test("a guest over the limit is told when the window really drops below it, not when the oldest run leaves", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const policy = await loadPolicy(db);
  Object.assign(policy.buckets.low.limits, { guest: 5 });
  policy.rateLimitPerMinute = 100;
  const axes = {
    tier: "guest" as const,
    telegramId: null,
    browserId: "br",
    ipAddress: "ip",
    fingerprint: "",
  };
  const hour = 3_600_000;
  for (let i = 0; i < 5; i++) {
    const at = now + i * hour;
    const result = await admitRunAtomic(db, policy, {
      env: {},
      axes,
      clientRequestId: `g${i}`,
      payloadHash: `g${i}`,
      threadId: null,
      questionText: `Q${i}`,
      quote: null,
      course: "",
      docId: "",
      nowMs: at,
    });
    if (result.kind !== "admitted") throw new Error(`Unexpected ${result.kind}`);
    await finalizeRunAtomic(db, {
      runId: result.runId,
      nowMs: at + 1,
      finalStatus: "done",
      messageStatus: "done",
      actualCostMicros: 0,
      isCostUncertain: false,
      contentTex: "Answer",
    });
  }
  // The limit drops to 3 with 5 runs in the window: two must leave before a slot is free,
  // so the third newest run (made at +2h) is the one that frees it.
  Object.assign(policy.buckets.low.limits, { guest: 3 });
  const blocked = await evaluateQuotasAndBudgets(db, policy, axes, now + 5 * hour);
  expect(blocked.block?.code).toBe("auth_required");
  expect(blocked.block?.nextAvailableAt).toBe(now + 2 * hour + 24 * hour);
  const atRelease = await evaluateQuotasAndBudgets(db, policy, axes, now + 26 * hour + 1);
  expect(atRelease.block).toBeNull();
});

test("serves a configured priority bucket only to eligible accounts and then uses high", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const policy = Object.assign(await loadPolicy(db), {
    priorityBuckets: [
      {
        id: "premium",
        model: "example-model",
        effort: "medium",
        pricingVersion: 3,
        pricing: {
          inputMicrosPer1M: 2_000_000,
          cachedInputMicrosPer1M: 100_000,
          cacheWriteMicrosPer1M: 2_500_000,
          outputMicrosPer1M: 10_000_000,
          minUncertainRoundMicros: 10_000,
        },
        limits: { extended: 1 },
      },
    ],
  });
  policy.rateLimitPerMinute = 2;
  const axes = {
    tier: "extended" as const,
    telegramId: 42,
    browserId: "br",
    ipAddress: "ip",
    fingerprint: "fp",
  };
  const request = (clientRequestId: string) =>
    admitRunAtomic(db, policy, {
      env: {},
      axes,
      clientRequestId,
      payloadHash: clientRequestId,
      threadId: null,
      questionText: "Test",
      quote: null,
      course: "",
      docId: "",
      nowMs: now,
    });

  expect(
    await evaluateQuotasAndBudgets(db, policy, { ...axes, tier: "student" }, now),
  ).toMatchObject({ bucket: "high" });
  expect(
    await evaluateQuotasAndBudgets(db, policy, { ...axes, telegramId: null }, now),
  ).toMatchObject({ bucket: "low" });

  const first = await request("first");
  expect(first).toMatchObject({
    kind: "admitted",
    bucket: "premium",
    route: { model: "example-model", effort: "medium", outputMicrosPer1M: 10_000_000 },
  });
  if (first.kind !== "admitted") throw new Error("Expected priority admission");
  await finalizeRunAtomic(db, {
    runId: first.runId,
    nowMs: now + 1,
    finalStatus: "stopped",
    messageStatus: "stopped",
    actualCostMicros: 0,
    isCostUncertain: true,
  });
  const priced = shim.sqlite
    .query("SELECT actual_cost_micros FROM usage_runs WHERE id = ?")
    .get(first.runId);
  expect(priced).toEqual({ actual_cost_micros: 10_000 });
  policy.buckets.low.limits.guest = 1;
  const guestAxes = { ...axes, tier: "guest" as const, telegramId: null, browserId: "guest" };
  // Guest IP and fingerprint quotas count every run from that address, as before priority buckets.
  expect(await evaluateQuotasAndBudgets(db, policy, guestAxes, now)).toMatchObject({
    allowed: false,
    bucket: "low",
  });
  const sameFingerprint = { ...guestAxes, browserId: "guest-2", ipAddress: "other-ip" };
  expect(await evaluateQuotasAndBudgets(db, policy, sameFingerprint, now)).toMatchObject({
    allowed: false,
    bucket: "low",
  });
  const second = await request("second");
  expect(second).toMatchObject({ kind: "admitted", bucket: "high" });
  expect(
    await evaluateQuotasAndBudgets(db, policy, axes, now, { checkConcurrency: false }),
  ).toMatchObject({ block: { code: "rate_limited" } });
});
