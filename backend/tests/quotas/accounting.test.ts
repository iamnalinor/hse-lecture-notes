import { expect, spyOn, test } from "bun:test";

import type { AdmitRunParams } from "../../src/quotas/types";

import initialPolicy from "../../policy.json";
import { TrackedD1 } from "../../src/db";
import { defined } from "../../src/defined";
import { admitRunAtomic } from "../../src/quotas/admit";
import { readBudgetSnapshot } from "../../src/quotas/budget-repo";
import { checkpointRound } from "../../src/quotas/checkpoint";
import { evaluateQuotasAndBudgets } from "../../src/quotas/evaluate";
import {
  didFinalizeRunAtomically,
  readRunAfterExpiry,
  sweepExpiredRuns,
} from "../../src/quotas/finalize";
import { loadPolicy } from "../../src/quotas/policy";
import { SqliteD1Shim } from "../support/d1";
import { makeTestEnv } from "../support/env";

const now = 1_700_000_000_000;

function fixture(globalLimit = 20_000, guestLimit = 20_000) {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const policy = {
    ...structuredClone(initialPolicy),
    budgets: {
      ...initialPolicy.budgets,
      weeklyGlobalUsdMicros: globalLimit,
      dailyGuestUsdMicros: guestLimit,
    },
  };
  async function admit(id: string, overrides: Partial<AdmitRunParams> = {}) {
    return await admitRunAtomic(db, policy, {
      env: { TELEGRAM_BOT_TOKEN: "", OWNER_TELEGRAM_ID: "" },
      axes: { tier: "guest", telegramId: null, browserId: id, ipAddress: id, fingerprint: "" },
      clientRequestId: id,
      payloadHash: id,
      course: "course",
      docId: "doc",
      threadId: null,
      questionText: id,
      quote: null,
      nowMs: now,
      ...overrides,
    });
  }
  async function didFinish(runId: string) {
    return await didFinalizeRunAtomically(db, {
      runId,
      nowMs: now,
      finalStatus: "done",
      messageStatus: "done",
      actualCostMicros: 250,
      isCostUncertain: false,
      contentTex: "answer",
    });
  }
  async function checkpoint(runId: string) {
    return await checkpointRound(db, policy, {
      runId,
      tier: "guest",
      bucket: "low",
      currentReservedMicros: 5000,
      cumulativeActualMicros: 4000,
      inputTokens: 1,
      cachedTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 2,
      toolCalls: 1,
      toolRounds: 1,
      nowMs: now,
    });
  }
  async function checkQuota(axes: AdmitRunParams["axes"], nowMs: number) {
    return await evaluateQuotasAndBudgets(db, policy, axes, nowMs, {
      checkConcurrency: false,
      checkRateLimit: false,
    });
  }
  return { shim, db, admit, finish: didFinish, checkpoint, policy, checkQuota };
}

test("a zero weekly budget blocks without a percentage warning", async () => {
  const { checkQuota } = fixture(0);
  const result = await checkQuota(
    { tier: "guest", telegramId: null, browserId: "b", ipAddress: "i", fingerprint: "" },
    now,
  );
  expect(result.block?.code).toBe("global_budget_exceeded");
  expect(result.weeklyWarnTriggered).toBe(false);
});

for (const limit of ["global", "guest"] as const) {
  test(`concurrent admissions reserve only the remaining ${limit} budget`, async () => {
    const { shim, db, admit } = limit === "global" ? fixture(5000) : fixture(20_000, 5000);
    const runs = await Promise.all([admit("a"), admit("b")]);
    expect(runs.filter((r) => r.kind === "admitted")).toHaveLength(1);
    expect(runs.find((r) => r.kind === "blocked")?.block.code).toBe(`${limit}_budget_exceeded`);
    expect((await readBudgetSnapshot(db, now)).globalReserved).toBe(5000);
    expect(shim.sqlite.query("SELECT COUNT(*) AS n FROM chat_threads").get()).toEqual({ n: 1 });
    expect(shim.sqlite.query("SELECT COUNT(*) AS n FROM chat_messages").get()).toEqual({ n: 2 });
  });

  test(`concurrent and replayed top-ups respect the ${limit} cap`, async () => {
    const { db, admit, checkpoint, finish } =
      limit === "global" ? fixture(11_500) : fixture(20_000, 11_500);
    const [a, b] = await Promise.all([admit("a"), admit("b")]);
    if (a.kind !== "admitted" || b.kind !== "admitted") {
      throw new Error("expected two runs");
    }
    const checkpoints = await Promise.all([checkpoint(a.runId), checkpoint(b.runId)]);
    expect(checkpoints.map((c) => c.canContinueToolRounds).toSorted(byTruth)).toEqual([
      false,
      true,
    ]);
    const winner = checkpoints[0].canContinueToolRounds ? a : b;
    expect((await checkpoint(winner.runId)).updatedReservedMicros).toBe(6500);
    expect(await readBudgetSnapshot(db, now)).toMatchObject({
      globalReserved: 11_500,
      guestReserved: 11_500,
    });
    await finish(winner.runId);
    expect((await checkpoint(winner.runId)).canContinueToolRounds).toBe(false);
    expect(await readBudgetSnapshot(db, now)).toMatchObject({
      globalReserved: 5000,
      globalActual7d: 4000,
    });
  });
}

const byTruth = (isLeft: boolean, isRight: boolean) => Number(isLeft) - Number(isRight);

test("failed settlement rolls back all writes and concurrent retries charge once", async () => {
  const { db, shim, admit, finish } = fixture();
  const run = await admit("a");
  if (run.kind !== "admitted") {
    throw new Error("expected admitted");
  }
  shim.sqlite.run(`CREATE TRIGGER fail_release BEFORE UPDATE ON budget_reserves
    BEGIN SELECT RAISE(ABORT, 'injected failure'); END;`);
  await expect(finish(run.runId)).rejects.toThrow("injected failure");
  expect(shim.sqlite.query("SELECT status, actual_cost_micros FROM usage_runs").get()).toEqual({
    status: "running",
    actual_cost_micros: 0,
  });
  expect(
    shim.sqlite.query("SELECT status, content_tex FROM chat_messages WHERE role='assistant'").get(),
  ).toEqual({ status: "running", content_tex: "" });
  expect(await readBudgetSnapshot(db, now)).toMatchObject({
    globalReserved: 5000,
    globalActual7d: 0,
  });
  shim.sqlite.run("DROP TRIGGER fail_release");
  const finished = await Promise.all([finish(run.runId), finish(run.runId)]);
  expect(finished.toSorted(byTruth)).toEqual([false, true]);
  expect(await readBudgetSnapshot(db, now)).toMatchObject({
    globalReserved: 0,
    globalActual7d: 250,
  });
});

test("a stale retry preserves later turns and the latest answer can still be retried", async () => {
  const { admit, finish, shim } = fixture();
  const first = await admit("owner");
  if (first.kind !== "admitted") {
    throw new Error("expected first turn");
  }
  await finish(first.runId);
  const second = await admit("owner", { clientRequestId: "second", threadId: first.threadId });
  if (second.kind !== "admitted") {
    throw new Error("expected second turn");
  }
  await finish(second.runId);
  const messages = shim.sqlite.query("SELECT * FROM chat_messages ORDER BY seq");
  const before = messages.all();
  const retry = async (id: string) =>
    await admit("owner", {
      clientRequestId: "retry",
      threadId: first.threadId,
      retryAssistantMessageId: id,
    });
  expect((await retry(first.assistantMessageId)).kind).toBe("conflict");
  expect(messages.all()).toEqual(before);
  expect(await retry(second.assistantMessageId)).toMatchObject({
    kind: "admitted",
    assistantMessageId: second.assistantMessageId,
    userMessageId: second.userMessageId,
  });
  expect(messages.all()).toHaveLength(4);
});

test("concurrent guest admissions on one IP can only occupy one active slot", async () => {
  const { admit, shim } = fixture();
  const sharedIp = async (browserId: string) =>
    await admit(browserId, {
      axes: { tier: "guest", telegramId: null, browserId, ipAddress: "shared", fingerprint: "" },
    });
  const results = await Promise.all([sharedIp("first"), sharedIp("second")]);
  expect(results.filter((r) => r.kind === "admitted")).toHaveLength(1);
  expect(results.find((r) => r.kind === "blocked")?.block.code).toBe("concurrent_run");
  expect(shim.sqlite.query("SELECT COUNT(*) AS n FROM chat_threads").get()).toEqual({ n: 1 });
});

for (const code of ["auth_required", "rate_limited"] as const) {
  test(`admission rechecks ${code} when another browser finishes during preflight`, async () => {
    const { admit, db, finish, policy } = fixture();
    if (code === "rate_limited") {
      policy.rateLimitPerMinute = 1;
    } else {
      policy.buckets.low.limits.guest = 1;
    }
    const sharedIp = async (id: string) =>
      await admit(id, {
        axes: {
          tier: "guest",
          telegramId: null,
          browserId: id,
          ipAddress: "shared",
          fingerprint: "",
        },
      });
    // Pause exactly at the first admission batch, after its optimistic reads.
    let isAdmissionPrepared = false;
    let isInterleaved = false;
    const prepare = db.prepare.bind(db);
    spyOn(db, "prepare").mockImplementation((sql) => {
      if (sql.startsWith("INSERT INTO usage_runs")) {
        isAdmissionPrepared = true;
      }
      return prepare(sql);
    });
    const batch = db.batch.bind(db);
    spyOn(db, "batch").mockImplementation(async <T>(stmts: D1PreparedStatement[]) => {
      if (isAdmissionPrepared && !isInterleaved) {
        isInterleaved = true;
        const winner = await sharedIp("winner");
        if (winner.kind !== "admitted") {
          throw new Error("expected winning browser to be admitted");
        }
        await finish(winner.runId);
      }
      return await batch<T>(stmts);
    });
    expect(await sharedIp("late")).toMatchObject({ kind: "blocked", block: { code } });
  });
}

test("admission rechecks thread ownership after a guest signs in", async () => {
  const { admit, finish, db, shim } = fixture();
  const first = await admit("owner");
  if (first.kind !== "admitted") {
    throw new Error("expected first turn");
  }
  await finish(first.runId);
  const prepare = db.prepare.bind(db);
  spyOn(db, "prepare").mockImplementation((sql) => {
    if (sql.startsWith("INSERT INTO usage_runs")) {
      shim.sqlite
        .query("UPDATE chat_threads SET telegram_id = 20, browser_id = NULL WHERE id = ?")
        .run(first.threadId);
    }
    return prepare(sql);
  });
  expect(
    await admit("owner", { clientRequestId: "after-login", threadId: first.threadId }),
  ).toMatchObject({ kind: "not_found" });
  expect(shim.sqlite.query("SELECT COUNT(*) AS n FROM chat_messages").get()).toEqual({ n: 2 });
});

test("continues one owned thread across home, course and document with per-turn context", async () => {
  const { shim, admit, finish } = fixture();
  const axes = {
    tier: "guest" as const,
    telegramId: null,
    browserId: "br",
    ipAddress: "ip",
    fingerprint: "fp",
  };
  let threadId: null | string = null;
  const pages: [string, string][] = [
    ["", ""],
    ["algebra", ""],
    ["algebra", "exam1"],
  ];
  for (const [course, docId] of pages) {
    const run = await admit(`request-${course}${docId}`, { axes, threadId, course, docId });
    if (run.kind !== "admitted") {
      throw new Error(run.kind);
    }
    threadId = run.threadId;
    await finish(run.runId);
  }
  expect(
    shim.sqlite
      .query("SELECT course, doc_id FROM chat_messages WHERE role = 'user' ORDER BY seq")
      .values(),
  ).toEqual([...pages]);
  expect(shim.sqlite.query("SELECT COUNT(*) FROM chat_threads").values()).toEqual([[1]]);
  expect((await admit("other", { threadId })).kind).toBe("not_found");
});

for (const axis of ["browser", "ip", "fingerprint"] as const) {
  test(`guest quota evaluation reclaims only an expired fourth run sharing the ${axis} daily limit`, async () => {
    const { db, shim, admit, finish, checkpoint, checkQuota } = fixture(1_000_000, 1_000_000);
    const browserId = "guest-browser";
    const ip = "192.0.2.8";
    const fp = "same-fingerprint";
    const trial = (state: "current" | "other", i: number) => ({
      tier: "guest" as const,
      telegramId: null,
      browserId: state === "current" && axis === "browser" ? browserId : `other-browser-${i}`,
      ipAddress: state === "current" && axis === "ip" ? ip : `other-ip-${i}`,
      fingerprint: state === "current" && axis === "fingerprint" ? fp : "",
    });
    for (let i = 0; i < 3; i++) {
      const run = await admit(`q-${i}`, { axes: trial("current", i) });
      if (run.kind !== "admitted") {
        throw new Error(run.kind);
      }
      await finish(run.runId);
    }
    const unrelated = await admit("unrelated", { axes: trial("other", 4) });
    const fourth = await admit("fourth", { axes: trial("current", 3) });
    if (fourth.kind !== "admitted" || unrelated.kind !== "admitted") {
      throw new Error("fixture");
    }
    await checkpoint(fourth.runId);
    const axes = {
      tier: "guest" as const,
      telegramId: null,
      browserId,
      ipAddress: ip,
      fingerprint: axis === "fingerprint" ? fp : "",
    };
    expect((await checkQuota(axes, now)).block).toMatchObject({ code: "auth_required" });
    const terminal = (id: string) =>
      defined(
        shim.sqlite
          .query<{ status: string; actual_cost_micros: number }, [string]>(
            "SELECT status, actual_cost_micros FROM usage_runs WHERE id=?",
          )
          .get(id),
      );
    expect(terminal(fourth.runId).status).toBe("running");
    const later = now + initialPolicy.staleRunTimeoutMs + 1;
    const [a, b] = await Promise.all([checkQuota(axes, later), checkQuota(axes, later)]);
    expect([a.block, b.block]).toEqual([null, null]);
    const stale = terminal(fourth.runId);
    expect(stale.status).toBe("error");
    expect(stale.actual_cost_micros).toBeGreaterThanOrEqual(4000);
    expect(terminal(unrelated.runId).status).toBe("running");
    const budget = await readBudgetSnapshot(db, later);
    expect(budget.guestActual24h).toBe(3 * 250 + stale.actual_cost_micros);
    expect(budget.guestReserved).toBe(5000);
    const spent = await admit("spent", { nowMs: later, axes: trial("current", 3) });
    if (spent.kind !== "admitted") {
      throw new Error(spent.kind);
    }
    await finish(spent.runId);
    expect((await checkQuota(axes, later + 1)).block).toMatchObject({ code: "auth_required" });
  });
}

for (const budget of ["dailyGuestUsdMicros", "weeklyGlobalUsdMicros"] as const) {
  test(`a guest recovers an expired fourth attempt before the ${budget} reserve rejects it`, async () => {
    const { db, admit, finish, policy, checkQuota } = fixture(1_000_000, 1_000_000);
    const axes = {
      tier: "guest" as const,
      telegramId: null,
      browserId: "guest-browser",
      ipAddress: "192.0.2.7",
      fingerprint: "",
    };
    for (let i = 0; i < 4; i++) {
      const run = await admit(`budget-${i}`, { axes });
      if (run.kind !== "admitted") {
        throw new Error(run.kind);
      }
      if (i < 3) {
        await finish(run.runId);
      }
    }
    policy.budgets[budget] = 8000;
    const expectedBlock =
      budget === "dailyGuestUsdMicros" ? "guest_budget_exceeded" : "global_budget_exceeded";
    expect((await checkQuota(axes, now)).block).toMatchObject({ code: expectedBlock });
    const later = now + initialPolicy.staleRunTimeoutMs + 1;
    expect((await checkQuota(axes, later)).block).toBeNull();
    const snapshot = await readBudgetSnapshot(db, later);
    expect(snapshot.guestReserved).toBe(0);
    expect(snapshot.guestActual24h).toBeGreaterThan(750);
    policy.budgets[budget] = snapshot.guestActual24h + policy.budgets.reserveLowMicros - 1;
    expect((await checkQuota(axes, later)).block).toMatchObject({ code: expectedBlock });
  });
}

for (const winner of ["completed", "extended"] as const) {
  test(`stale status returns the committed state when another transaction ${winner} the run`, async () => {
    const { db, shim, admit, finish } = fixture();
    const run = await admit("racing-expiry");
    if (run.kind !== "admitted") {
      throw new Error(run.kind);
    }
    const at = now + initialPolicy.staleRunTimeoutMs + 1;
    const batch = db.batch.bind(db);
    let isInterleaved = false;
    spyOn(db, "batch").mockImplementation(async <T>(stmts: D1PreparedStatement[]) => {
      if (!isInterleaved) {
        isInterleaved = true;
        if (winner === "completed") {
          await finish(run.runId);
        } else {
          shim.sqlite
            .query("UPDATE usage_runs SET expires_at = ? WHERE id = ?")
            .run(at + 1000, run.runId);
        }
      }
      return await batch<T>(stmts);
    });
    const committed = await readRunAfterExpiry(db, { id: run.runId, actual_cost_micros: 0 }, at);
    expect(isInterleaved).toBe(true);
    if (winner === "completed") {
      expect(committed?.status).toBe("done");
      expect(await readBudgetSnapshot(db, at)).toMatchObject({
        guestActual24h: 250,
        guestReserved: 0,
      });
    } else {
      expect(committed).toEqual({ status: "running", expires_at: at + 1000, errorCode: null });
      expect(await readBudgetSnapshot(db, at)).toMatchObject({
        guestActual24h: 0,
        guestReserved: 5000,
      });
    }
  });
}

test("empty fingerprint is excluded so uBlock guests do not share one slot", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const env = makeTestEnv(shim.asD1());
  const policy = await loadPolicy(db);
  const ts = 1_700_000_000_000;

  // Guest A (uBlock -> fp="") starts a running request
  const a = await admitRunAtomic(db, policy, {
    env,
    axes: {
      tier: "guest",
      telegramId: null,
      browserId: "br_A",
      ipAddress: "192.0.2.1",
      fingerprint: "",
    },
    clientRequestId: "r-a",
    payloadHash: "h-a",
    threadId: null,
    course: "discrete",
    docId: "01",
    questionText: "Q1",
    quote: null,
    nowMs: ts,
  });
  expect(a.kind).toBe("admitted");

  // Guest B (different IP + browser, also uBlock -> fp="") MUST still be admitted!
  const b = await admitRunAtomic(db, policy, {
    env,
    axes: {
      tier: "guest",
      telegramId: null,
      browserId: "br_B",
      ipAddress: "192.0.2.2",
      fingerprint: "",
    },
    clientRequestId: "r-b",
    payloadHash: "h-b",
    threadId: null,
    course: "discrete",
    docId: "01",
    questionText: "Q2",
    quote: null,
    nowMs: ts + 100,
  });
  expect(b.kind).toBe("admitted");
});

test("single-finalization CAS prevents double reserve release and double budget charge", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const env = makeTestEnv(shim.asD1());
  const policy = await loadPolicy(db);
  const ts = 1_700_000_000_000;

  const adm = await admitRunAtomic(db, policy, {
    env,
    axes: {
      tier: "guest",
      telegramId: null,
      browserId: "br_1",
      ipAddress: "192.0.2.1",
      fingerprint: "fp_1",
    },
    clientRequestId: "r-cas",
    payloadHash: "h-cas",
    threadId: null,
    course: "discrete",
    docId: "01",
    questionText: "Q",
    quote: null,
    nowMs: ts,
  });
  expect(adm.kind).toBe("admitted");
  if (adm.kind !== "admitted") {
    throw new Error("expected admitted");
  }

  const before = await readBudgetSnapshot(db, ts);
  expect(before.globalReserved).toBe(policy.budgets.reserveLowMicros);
  expect(before.guestReserved).toBe(policy.budgets.reserveLowMicros);

  // Concurrent finalization attempts: only first wins
  const isFirstOk = await didFinalizeRunAtomically(db, {
    runId: adm.runId,
    finalStatus: "done",
    messageStatus: "done",
    contentTex: "Answer",
    actualCostMicros: 3500,
    isCostUncertain: false,
    nowMs: ts + 2000,
  });
  const isSecondOk = await didFinalizeRunAtomically(db, {
    runId: adm.runId,
    finalStatus: "stopped",
    messageStatus: "stopped",
    contentTex: "Partial",
    actualCostMicros: 3500,
    isCostUncertain: true,
    nowMs: ts + 2001,
  });

  expect(isFirstOk).toBe(true);
  expect(isSecondOk).toBe(false);

  const after = await readBudgetSnapshot(db, ts + 3000);
  expect(after.globalReserved).toBe(0);
  expect(after.guestReserved).toBe(0);
  expect(after.globalActual7d).toBe(3500);
  expect(after.guestActual24h).toBe(3500);
});

test("expired running sweep releases reserve and charges uncertain cost", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const env = makeTestEnv(shim.asD1());
  const policy = await loadPolicy(db);
  const ts = 1_700_000_000_000;

  const adm = await admitRunAtomic(db, policy, {
    env,
    axes: {
      tier: "guest",
      telegramId: null,
      browserId: "br_exp",
      ipAddress: "192.0.2.3",
      fingerprint: "fp_exp",
    },
    clientRequestId: "r-exp",
    payloadHash: "h-exp",
    threadId: null,
    course: "discrete",
    docId: "01",
    questionText: "Q",
    quote: null,
    nowMs: ts,
  });
  expect(adm.kind).toBe("admitted");

  const swept = await sweepExpiredRuns(db, ts + policy.staleRunTimeoutMs + 1000);
  expect(swept).toBe(1);

  const snap = await readBudgetSnapshot(db, ts + policy.staleRunTimeoutMs + 2000);
  expect(snap.globalReserved).toBe(0);
  expect(snap.globalActual7d).toBeGreaterThanOrEqual(1000);
});

test("student high and low buckets degrade cleanly and EXPLAIN uses created_at in rate limit", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const ts = 1_700_000_000_000;
  const policy = await loadPolicy(db);
  policy.buckets.high.limits.student = 2;
  policy.buckets.low.limits.student = 3;

  // Insert 2 completed high runs
  for (let i = 0; i < 2; i += 1) {
    await db.run(
      db
        .prepare(
          `INSERT INTO usage_runs (id, owner_key, client_request_id, payload_hash, thread_id, user_message_id, assistant_message_id, created_at, updated_at, expires_at, status, tier, quota_bucket, model, reasoning_effort, telegram_id, browser_id, ip_address, fingerprint)
             VALUES (?, 'tg:42', ?, 'h', 't', 'u', 'a', ?, ?, ?, 'done', 'student', 'high', 'gpt-6.1-terra', 'medium', 42, 'br_42', '1.1.1.1', '')`,
        )
        .bind(`run_h_${i}`, `cid_h_${i}`, ts - 100_000 + i * 1000, ts, ts),
    );
  }

  const evalDegraded = await evaluateQuotasAndBudgets(
    db,
    policy,
    {
      tier: "student",
      telegramId: 42,
      browserId: "br_42",
      ipAddress: "192.0.2.1",
      fingerprint: "",
    },
    ts,
  );
  expect(evalDegraded.allowed).toBe(true);
  expect(evalDegraded.bucket).toBe("low");
  expect(evalDegraded.degraded.active).toBe(true);
  expect(evalDegraded.degraded.restoresAt).toBe(ts - 100_000 + 86_400_000);

  // Verify EXPLAIN QUERY PLAN uses both telegram_id, quota_bucket AND created_at range!
  const plan = shim.explainQueryPlan(
    "SELECT COUNT(*) AS cnt, MIN(created_at) AS oldest FROM usage_runs WHERE telegram_id = ? AND quota_bucket IN ('high', 'low') AND created_at >= ?",
    42,
    ts - 60_000,
  );
  expect(plan.join(" ")).toContain("idx_usage_runs_tg");
  expect(plan.join(" ")).toContain("created_at>");
});

test("checkpointRound tops up reserve when actual spend approaches initial reserve", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const env = makeTestEnv(shim.asD1());
  const policy = await loadPolicy(db);
  const ts = 1_700_000_000_000;

  const adm = await admitRunAtomic(db, policy, {
    env,
    axes: {
      tier: "guest",
      telegramId: null,
      browserId: "br_cp",
      ipAddress: "192.0.2.4",
      fingerprint: "fp_cp",
    },
    clientRequestId: "r-cp",
    payloadHash: "h-cp",
    threadId: null,
    course: "discrete",
    docId: "01",
    questionText: "Q",
    quote: null,
    nowMs: ts,
  });
  expect(adm.kind).toBe("admitted");
  if (adm.kind !== "admitted") {
    throw new Error("expected admitted");
  }

  const cp = await checkpointRound(db, policy, {
    runId: adm.runId,
    tier: "guest",
    bucket: "low",
    currentReservedMicros: adm.reserveMicros,
    cumulativeActualMicros: 6000,
    inputTokens: 50_000,
    cachedTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 2000,
    toolRounds: 1,
    toolCalls: 2,
    nowMs: ts + 1000,
  });

  expect(cp.canContinueToolRounds).toBe(true);
  expect(cp.updatedReservedMicros).toBeGreaterThan(adm.reserveMicros);
  const snap = await readBudgetSnapshot(db, ts + 2000);
  expect(snap.globalReserved).toBe(cp.updatedReservedMicros);
});

test("a budget alert holds up neither the question nor its refusal", async () => {
  const never = spyOn(globalThis, "fetch").mockImplementation(
    (async () => await new Promise<never>(() => undefined)) as unknown as typeof fetch,
  );
  try {
    // One reserve of 5000 is over the warning threshold of 80%.
    const { admit } = fixture(6000);
    const deferred: Promise<void>[] = [];
    const params = {
      env: { TELEGRAM_BOT_TOKEN: "test", OWNER_TELEGRAM_ID: "1" },
      defer: (work: Promise<void>) => {
        deferred.push(work);
      },
    };
    expect((await admit("a", params)).kind).toBe("admitted");
    expect((await admit("b", params)).kind).toBe("blocked");
    expect(deferred.length).toBeGreaterThan(0);
  } finally {
    never.mockRestore();
  }
});

test("zero disables the minute limit at both evaluation and atomic admission", async () => {
  const { policy, admit } = fixture();
  policy.rateLimitPerMinute = 0;
  expect((await admit("first")).kind).toBe("admitted");
});
