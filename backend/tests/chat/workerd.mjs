import { convertV4MiniflareOptions, Miniflare } from "miniflare";
// Real Worker, HTTP stream, Durable Object, legacy WebSocket and D1. Only outbound services are replaced.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { experimental_readRawConfig, unstable_splitSqlQuery } from "wrangler";

const origin = "https://site.test";
const api = "https://api.test";
const text = "Сумма равна четырем.";
const directory = await mkdtemp(path.join(tmpdir(), "hse-chat-workerd-"));
// eslint-disable-next-line sonarjs/no-os-command-from-path -- the repository's own tool, found on PATH like every package script
execFileSync("bunx", ["wrangler", "deploy", "--dry-run", "--outdir", directory], {
  env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
});

/**
The rate limit bindings of `wrangler.jsonc`, read by Wrangler's own config parser; local Miniflare
keeps their counters in memory.
*/
const rateLimits = Object.fromEntries(
  experimental_readRawConfig({ config: "wrangler.jsonc" }).rawConfig.ratelimits.map(
    ({ name, namespace_id, simple }) => [name, { namespace_id, simple }],
  ),
);

/** Miniflare aligns the window of every rate limit binding to the wall-clock minute. */
const WINDOW_MS = 60_000;
const windowIndex = (nowMs) => Math.floor(nowMs / WINDOW_MS);

/**
Runs `series` until one run has stayed inside a single window: a run that crossed a minute boundary
saw the counter reset under it and says nothing about the limit. Each run gets its own number.
*/
const withinOneWindow = async (series, nowMs = Date.now) => {
  for (let run = 0; ; run++) {
    const window = windowIndex(nowMs());
    const result = await series(run);
    if (windowIndex(nowMs()) === window) {
      return result;
    }
  }
};

const calls = { homework: 0, provider: 0 };
let pauseProvider = null;
const modelInputs = [];
const gate = Promise.withResolvers();
let isPublished = false;
function homework(request) {
  calls.homework++;
  const group = new URL(request.url).pathname.split("/", 3)[2];
  const changed = isPublished && group === "261";
  const etag = changed ? '"2"' : '"1"';
  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304 });
  }
  const icon = changed ? '<img src="/img/ac_0.svg">' : "";
  return new Response(
    `<html><head><title>Домашнее задание для группы ${group}</title></head><body>
    <div id="tablink_hw1"></div><div id="block_hw1"><a href="?contest_id=2401">ДЗ</a>
    <table><tr><td class="student">Примеров А.</td><td>1</td><td class="dot">${icon}</td></tr></table>
    </div><footer>Обновлено 12 декабря 2026 в 02:${changed ? "25" : "20"}.</footer></body></html>`,
    { headers: { etag } },
  );
}
const options = {
  modules: true,
  script: await readFile(path.join(directory, "index.js"), "utf8"),
  compatibilityDate: "2026-11-23",
  cf: {},
  d1Databases: ["DB"],
  r2Buckets: ["ARCHIVE_BUCKET"],
  durableObjects: {
    CHAT_RUNNER: { className: "ChatRunner", useSQLite: true },
    HOMEWORK_SYNC: { className: "HomeworkSync", useSQLite: true },
  },
  ratelimits: rateLimits,
  bindings: {
    ALLOWED_ORIGINS: origin,
    TURNSTILE_EXPECTED_HOSTNAMES: "site.test",
    TURNSTILE_SECRET_KEY: "local-turnstile",
    ALLOWANCE_JWT_SECRET: "local-allowance",
    BROWSER_TOKEN_SECRET: "local-browser",
    LLM_PROVIDER: "openai",
    OPENAI_BASE_URL: "https://provider.test/v1",
    OPENAI_API_KEY: "local-fixture",
  },
  outboundService: async (request) => {
    if (request.url.startsWith("https://contest.solutions/hse/")) {
      return homework(request);
    }
    if (request.url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
      const isSuccess =
        new URLSearchParams(await request.text()).get("response") === "local-challenge";
      return Response.json({ success: isSuccess, hostname: "site.test" });
    }
    assert.equal(request.url, "https://provider.test/v1/responses");
    assert.equal(request.headers.get("authorization"), "Bearer local-fixture");
    const body = await request.json();
    calls.provider++;
    modelInputs.push(JSON.stringify(body.input));
    await gate.promise;
    if (pauseProvider !== null) {
      await pauseProvider;
    }
    // The topic comes in the same response as the answer while the thread has none (`title_required`).
    // Only the latest state marker counts: older snapshots in the history keep their own value.
    const states = JSON.stringify(body.input)
      .matchAll(/\\"title_required\\":(true|false)/gu)
      .toArray();
    const isTitleRequired = states.at(-1)?.[1] === "true";
    const output = [
      { type: "message", role: "assistant", content: [{ type: "output_text", text }] },
      ...(isTitleRequired
        ? [
            {
              type: "function_call",
              call_id: `call-topic-${calls.provider}`,
              name: "set_topic",
              arguments: JSON.stringify({ title: "Арифметика" }),
            },
          ]
        : []),
      {
        type: "function_call",
        call_id: `call-suggestion-${calls.provider}`,
        name: "suggest_reply",
        arguments: JSON.stringify({ suggestion: "а почему так" }),
      },
    ];
    const event = {
      type: "response.completed",
      response: {
        id: "resp-local",
        status: "completed",
        output,
        usage: { input_tokens: 100, output_tokens: 10 },
      },
    };
    return new Response(`data: ${JSON.stringify(event)}\n\n`, {
      headers: { "Content-Type": "text/event-stream" },
    });
  },
};
const mf = new Miniflare(convertV4MiniflareOptions(options));
const byText = (a, b) => a.localeCompare(b);

async function gunzipJson(body) {
  const unzipped = body.pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(unzipped).text());
}

async function request(path, init = {}) {
  return mf.dispatchFetch(api + path, { ...init, headers: { origin, ...init.headers } });
}

async function send(frame) {
  return request("/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(frame),
  });
}

async function connect(frame, stopAt) {
  const response = await send(frame);
  if (!response.ok) {
    return response.json();
  }
  assert.equal(response.headers.get("content-type"), "application/x-ndjson; charset=utf-8");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        throw new Error(`Missing ${stopAt}`);
      }
      pending += value;
      let split;
      while ((split = pending.indexOf("\n")) !== -1) {
        const event = JSON.parse(pending.slice(0, split));
        pending = pending.slice(split + 1);
        if (event.type === stopAt || event.type === "error") {
          return event;
        }
      }
    }
  } finally {
    await reader.cancel();
  }
}

try {
  for (const clientId of [undefined, " "]) {
    if (clientId !== undefined) {
      options.bindings.TELEGRAM_CLIENT_ID = clientId;
      await mf.setOptions(convertV4MiniflareOptions(options));
    }
    const unavailable = await request("/v1/health");
    assert.equal(unavailable.status, 503);
    const failure = await unavailable.json();
    assert.equal(failure.code, "configuration_error");
    assert.doesNotMatch(failure.message, /TELEGRAM_CLIENT_ID/);
  }
  options.bindings.TELEGRAM_CLIENT_ID = "local-client";
  await mf.setOptions(convertV4MiniflareOptions(options));
  assert.equal((await request("/v1/health")).status, 200);
  // A deployment may hold named connections only: nothing but a question needs a model key.
  const defaultKey = options.bindings.OPENAI_API_KEY;
  delete options.bindings.OPENAI_API_KEY;
  options.bindings.LLM_CONNECTIONS = JSON.stringify({
    claude: { protocol: "anthropic", baseUrl: "https://provider.test", apiKey: "local-fixture" },
  });
  await mf.setOptions(convertV4MiniflareOptions(options));
  assert.equal((await request("/v1/health")).status, 200);
  delete options.bindings.LLM_CONNECTIONS;
  options.bindings.OPENAI_API_KEY = defaultKey;
  await mf.setOptions(convertV4MiniflareOptions(options));
  const db = await mf.getD1Database("DB");
  const directory = await readdir("migrations");
  const migrations = directory.filter((n) => n.endsWith(".sql")).toSorted(byText);
  for (const name of migrations) {
    if (name === "0006_chat_retention_and_lookup.sql") {
      await db
        .prepare(`INSERT INTO service_config(key,value_json,updated_at)
        VALUES ('policy','{"archiveAfterDays":30,"custom":42}',0)`)
        .run();
    }
    const statements = unstable_splitSqlQuery(await readFile(`migrations/${name}`, "utf8"));
    await db.batch(statements.map((sql) => db.prepare(sql)));
  }
  const migrated = await db
    .prepare("SELECT value_json FROM service_config WHERE key='policy'")
    .first("value_json");
  assert.deepEqual(JSON.parse(migrated), {
    archiveAfterDays: 90,
    agentReplayAfterDays: 7,
    archiveEnabled: false,
    archiveMaxBatches: 5,
    custom: 42,
  });
  await db.prepare("DELETE FROM service_config WHERE key='policy'").run();
  // Homework must work before chat policy is initialized.
  const cron = experimental_readRawConfig({ config: "wrangler.jsonc" }).rawConfig.triggers.crons[1];
  const poll = async (scheduledTime) => (await mf.getWorker()).scheduled({ cron, scheduledTime });
  const revision = () =>
    db.prepare("SELECT revision FROM aiya_homework_snapshot").first("revision");
  await poll(300_000);
  assert.equal(await revision(), 1);
  await poll(600_000);
  assert.equal(await revision(), 1);
  isPublished = true;
  await poll(900_000);
  await poll(600_000);
  assert.equal(calls.homework, 30);
  assert.equal(await revision(), 2);
  assert.deepEqual(
    (
      await db
        .prepare(
          "SELECT group_id,old_status,new_status,retrieved_at FROM aiya_homework_status_events",
        )
        .all()
    ).results,
    [
      {
        group_id: 261,
        old_status: null,
        new_status: "AC",
        retrieved_at: Date.parse("2026-12-11T23:25Z"),
      },
    ],
  );
  const policy = JSON.parse(await readFile("policy.json", "utf8"));
  await db
    .prepare("INSERT INTO service_config (key, value_json, updated_at) VALUES ('policy', ?, ?)")
    .bind(
      JSON.stringify({
        ...policy,
        archiveEnabled: true,
        archiveMaxBatches: 10,
      }),
      Date.now(),
    )
    .run();
  const allowance = (token, browserToken, ip = "192.0.2.1") =>
    request("/v1/allowance", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": ip },
      body: JSON.stringify({ turnstileToken: token, browserToken }),
    });
  assert.equal((await allowance("rejected")).status, 403);
  const issued = await allowance("local-challenge");
  assert.equal(issued.status, 200);
  const { browserToken, allowanceToken, maxQuestionChars } = await issued.json();
  // The relay's copy of the allowance travels as a first-party cookie scoped to the relay path.
  assert.equal(
    issued.headers.get("Set-Cookie"),
    `hse_allowance=${allowanceToken}; HttpOnly; Secure; SameSite=Lax; Path=/v1/ejudge/ws; Max-Age=1800`,
  );
  // A credentialed call is only exposed to the one origin that asked, never to `*`.
  assert.equal(issued.headers.get("Access-Control-Allow-Credentials"), "true");
  assert.equal(issued.headers.get("Access-Control-Allow-Origin"), origin);
  const preflight = await request("/v1/allowance", { method: "OPTIONS" });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Credentials"), "true");
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), origin);
  const frame = {
    type: "send",
    course: "",
    docId: "",
    text: "Сколько будет два плюс два?",
    clientRequestId: "workerd-1",
    browserToken,
    allowanceToken,
    // A current page states its session; `null` is a guest's.
    sessionToken: null,
  };
  const legacy = await request("/v1/messages", { headers: { upgrade: "websocket" } });
  assert.equal(legacy.status, 101);
  const notice = new Promise((resolve) =>
    legacy.webSocket.addEventListener("message", (ev) => resolve(JSON.parse(ev.data)), {
      once: true,
    }),
  );
  legacy.webSocket.accept();
  assert.equal((await notice).code, "client_update_required");
  legacy.webSocket.close();
  const oversized = await send({ ...frame, text: "я".repeat(21_000) });
  assert.equal(oversized.status, 413);
  const malformed = await request("/v1/messages", { method: "POST", body: "{" });
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).code, "invalid_json");
  const forbidden = await request("/v1/messages", {
    method: "POST",
    headers: { origin: "https://other.test" },
    body: JSON.stringify(frame),
  });
  assert.equal(forbidden.status, 403);
  const rejectedResponse = await send({ ...frame, allowanceToken: "invalid" });
  assert.equal(rejectedResponse.status, 401);
  const rejected = await rejectedResponse.json();
  assert.equal(rejected.type, "error");
  assert.equal(rejected.code, "allowance_expired");
  assert.equal(calls.provider, 0);

  const setQuestionLimit = (limit) =>
    db
      .prepare(
        "UPDATE service_config SET value_json=json_set(value_json,'$.maxQuestionChars',?) WHERE key='policy'",
      )
      .bind(limit)
      .run();
  await setQuestionLimit(17);
  const reduced = await (await allowance("local-challenge", browserToken)).json();
  assert.equal(reduced.maxQuestionChars, 17);
  const limitedFrame = { ...frame, allowanceToken: reduced.allowanceToken };
  const limited = await connect(limitedFrame, "error");
  assert.equal(limited.code, "question_too_long");
  assert.equal(limited.message, "Сократи вопрос до 17 символов.");
  // The refusal names the limit in force, so a page can correct the number it cached.
  assert.equal(limited.maxQuestionChars, 17);
  assert.equal(calls.provider, 0);
  // The allowance fixes no limit: a question is checked against the policy in force when it arrives.
  await setQuestionLimit(maxQuestionChars);
  const raised = await (await allowance("local-challenge", browserToken)).json();
  assert.equal(raised.maxQuestionChars, maxQuestionChars);
  // A frame without the session field comes from a page older than the allowance.
  const { sessionToken: _sessionToken, ...oldPage } = frame;
  const outdated = await connect({ ...oldPage, clientRequestId: "old-page" }, "error");
  assert.equal(outdated.code, "client_update_required");
  // The page shows this message alone: it names the cause and the status itself.
  assert.equal(
    outdated.message,
    "Эта версия страницы использует старый протокол чата (HTTP 400). Скопируй вопрос и обнови страницу.",
  );
  const namedSession = await connect(
    { ...frame, clientRequestId: "unknown-session", sessionToken: "not-a-session" },
    "error",
  );
  assert.equal(namedSession.code, "session_expired");

  const quote = { label: "Конспект", tex: "Пример из исходной версии." };
  await db
    .prepare(`INSERT INTO course_documents (id, course, doc_kind, doc_id, title, outline_json, body_tex, content_hash, updated_at)
    VALUES ('fixture','algebra','lecture','01','Арифметика','[]',?,'fixture',1)`)
    .bind(quote.tex)
    .run();
  Object.assign(frame, { course: "algebra", docId: "01", quote });
  const meta = await connect({ ...frame, allowanceToken: raised.allowanceToken }, "meta");
  assert.equal(meta.type, "meta", JSON.stringify(meta));
  const owned = { headers: { "X-Browser-Token": browserToken } };
  const statusPath = `/v1/runs/${meta.runId}/status`;
  assert.equal((await (await request(statusPath, owned)).json()).status, "running");
  gate.resolve();
  let status;
  for (let attempt = 0; attempt < 100; attempt++) {
    const res = await request(statusPath, owned);
    assert.equal(res.status, 200);
    status = (await res.json()).status;
    if (status !== "running") {
      break;
    }
    await delay(50);
  }
  assert.equal(status, "done");
  assert.equal(calls.provider, 1);
  const history = await request(`/v1/thread?threadId=${meta.threadId}`, owned);
  assert.equal(history.status, 200);
  const { thread } = await history.json();
  assert.deepEqual(
    thread.messages.map((m) => [m.role, m.contentTex]),
    [
      ["user", frame.text],
      ["assistant", text],
    ],
  );
  assert.equal(thread.messages[1].runId, meta.runId);
  assert.equal(thread.messages[1].status, "done");
  assert.equal(thread.messages[1].suggestion, "а почему так");
  // The topic came beside the answer, in the same response, and was saved.
  assert.equal(thread.generatedTitle, "Арифметика");
  await db
    .prepare("UPDATE course_documents SET body_tex='Исправленный пример.' WHERE id='fixture'")
    .run();
  const fresh = await connect({ ...frame, clientRequestId: "fresh-selection" }, "error");
  assert.equal(fresh.code, "invalid_quote");
  assert.match(fresh.message, /выдели|выбери/i);
  assert.equal(calls.provider, 1);

  await db.prepare("DELETE FROM course_documents WHERE id='fixture'").run();
  // The original POST was accepted, but its acknowledgement could have been lost.
  await setQuestionLimit(1);
  const renewed = await (await allowance("local-challenge", browserToken)).json();
  const renewedFrame = { ...frame, allowanceToken: renewed.allowanceToken };
  const recovered = await connect(renewedFrame, "done");
  assert.equal(recovered.replayed, true, JSON.stringify(recovered));
  assert.equal(recovered.runId, meta.runId);
  assert.equal((await send({ ...frame, text: `${frame.text}!` })).status, 409);
  assert.equal(
    (await connect({ ...renewedFrame, clientRequestId: "fresh-limited" }, "error")).code,
    "question_too_long",
  );
  assert.equal(calls.provider, 1);
  await setQuestionLimit(maxQuestionChars);
  assert.equal((await connect(frame, "done")).runId, meta.runId);
  const retry = {
    ...renewedFrame,
    threadId: meta.threadId,
    retryAssistantMessageId: meta.assistantMessageId,
    clientRequestId: "stored-question",
    course: "other",
    docId: "unknown",
    text: "Другой вопрос",
    quote: { label: "Другое", tex: "Другая цитата" },
  };
  const foreignAllowance = await allowance("local-challenge", undefined, "192.0.2.2");
  assert.equal(foreignAllowance.status, 200);
  const foreign = await foreignAllowance.json();
  const denied = await connect(
    { ...retry, browserToken: foreign.browserToken, allowanceToken: foreign.allowanceToken },
    "error",
  );
  assert.equal(denied.code, "thread_not_found");
  assert.equal(calls.provider, 1);
  // The guard itself: a run that crossed a window is repeated, not trusted.
  let clock = 1000;
  const runs = [];
  const guarded = await withinOneWindow(
    (run) => {
      runs.push(run);
      clock += run === 0 ? WINDOW_MS : 1;
      return run;
    },
    () => clock,
  );
  assert.deepEqual([guarded, runs], [1, [0, 1]]);
  // The limit is taken on a network key of its own, so the browser checks above do not count:
  // the (limit + 1)st check in one window is refused with the wait, before Turnstile, and sets no
  // cookie. The numbers come from the loaded config.
  const { limit: allowanceLimit } = rateLimits.ALLOWANCE_RATE_LIMIT_PER_NETWORK.simple;
  const fromNetwork = (run) =>
    request("/v1/allowance", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": `198.51.100.${run}` },
      body: JSON.stringify({ turnstileToken: "local-challenge" }),
    });
  const checks = await withinOneWindow(async (run) => {
    const responses = [];
    for (let check = 0; check <= allowanceLimit; check++) {
      responses.push(await fromNetwork(run));
    }
    return responses;
  });
  assert.deepEqual(
    checks.map((response) => response.status),
    [...Array.from({ length: allowanceLimit }, () => 200), 429],
  );
  const limitedBrowser = checks.at(-1);
  assert.equal(limitedBrowser.headers.get("Retry-After"), "60");
  // `Retry-After` is not CORS-safelisted: the Worker exposes it, or a page cannot read the wait.
  assert.equal(limitedBrowser.headers.get("Access-Control-Expose-Headers"), "Retry-After");
  assert.equal(limitedBrowser.headers.get("Access-Control-Allow-Origin"), origin);
  assert.equal(limitedBrowser.headers.get("Set-Cookie"), null);
  assert.equal((await limitedBrowser.json()).code, "rate_limited");
  const retried = await connect(retry, "done");
  assert.equal(retried.type, "done", JSON.stringify(retried));
  assert.equal(retried.status, "done");
  assert.equal(retried.suggestion, "а почему так");
  assert.match(modelInputs.at(-1), /Пример из исходной версии/);
  assert.doesNotMatch(modelInputs.at(-1), /Другая цитата|Другой вопрос|unknown/);
  // An old answer in an active thread loses replay only. The API and the next
  // model invocation must both retain the visible conversation.
  const worker = await mf.getWorker();
  const readThread = async () =>
    (await (await request(`/v1/thread?threadId=${meta.threadId}`, owned)).json()).thread;
  await db
    .prepare("UPDATE chat_messages SET updated_at=1 WHERE thread_id=?")
    .bind(meta.threadId)
    .run();
  const beforeCleanup = await readThread();
  const replayCount = () =>
    db
      .prepare(
        "SELECT count(*) AS n FROM chat_messages WHERE thread_id=? AND agent_items_json IS NOT NULL",
      )
      .bind(meta.threadId)
      .first("n");
  assert.equal(await replayCount(), 1);
  await worker.scheduled({ cron: "17 3 * * *" });
  assert.equal(await replayCount(), 0);
  assert.deepEqual(await readThread(), beforeCleanup);
  const followup = await connect(
    {
      ...renewedFrame,
      threadId: meta.threadId,
      clientRequestId: "after-cleanup",
      text: "Объясни подробнее",
      course: "",
      docId: "",
      quote: null,
    },
    "done",
  );
  assert.equal(followup.status, "done", JSON.stringify(followup));
  assert.ok(modelInputs.at(-1).includes(text));
  assert.ok(modelInputs.at(-1).includes(frame.text));
  assert.equal(await replayCount(), 1);
  // Explicit stopping is owner-only and differs from simply detaching a reader.
  const stopGate = Promise.withResolvers();
  pauseProvider = stopGate.promise;
  const stopFrame = {
    ...frame,
    course: "",
    docId: "",
    quote: null,
    clientRequestId: "explicit-stop",
  };
  const stopResponse = await send(stopFrame);
  assert.equal(stopResponse.status, 200);
  const reader = stopResponse.body.pipeThrough(new TextDecoderStream()).getReader();
  const first = await reader.read();
  const stopMeta = JSON.parse(first.value.trim());
  assert.equal(stopMeta.type, "meta");
  const replayed = await connect(stopFrame, "done");
  assert.equal(replayed.runId, stopMeta.runId);
  assert.equal(replayed.replayed, true);
  const stopPath = `/v1/runs/${stopMeta.runId}/stop`;
  assert.equal((await request(stopPath, { method: "POST" })).status, 401);
  assert.equal(
    (
      await request(stopPath, {
        method: "POST",
        headers: { "X-Browser-Token": foreign.browserToken },
      })
    ).status,
    403,
  );
  assert.equal((await request(stopPath, { method: "POST", ...owned })).status, 204);
  stopGate.resolve();
  let remainder = "";
  while (true) {
    const item = await reader.read();
    if (item.done) {
      break;
    }
    remainder += item.value;
  }
  assert.equal(JSON.parse(remainder.trim().split("\n").at(-1)).status, "stopped");
  assert.equal((await request(stopPath, { method: "POST", ...owned })).status, 204);
  assert.equal(
    await db
      .prepare("SELECT status FROM usage_runs WHERE id=?")
      .bind(stopMeta.runId)
      .first("status"),
    "stopped",
  );
  pauseProvider = null;
  // A status request for the twelfth expired run only settles that owned run.
  await db
    .prepare(`WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<12)
    INSERT INTO usage_runs(id,owner_key,client_request_id,payload_hash,thread_id,user_message_id,assistant_message_id,
      created_at,updated_at,expires_at,status,tier,quota_bucket,model,reasoning_effort,pricing_version,browser_id,ip_address,fingerprint)
    SELECT 'old-'||n,owner_key,'stale-'||n,payload_hash,'stale-thr-'||n,'stale-user-'||n,'stale-asst-'||n,
      1,1,n,'running',tier,quota_bucket,model,reasoning_effort,pricing_version,browser_id,ip_address,fingerprint
    FROM seq JOIN usage_runs ON id=?`)
    .bind(meta.runId)
    .run();
  const expired = await (await request("/v1/runs/old-12/status", owned)).json();
  assert.equal(expired.status, "error");
  assert.equal(
    await db.prepare("SELECT status FROM usage_runs WHERE id='old-12'").first("status"),
    "error",
  );
  assert.equal(
    await db
      .prepare("SELECT count(*) AS n FROM usage_runs WHERE id LIKE 'old-%' AND status='running'")
      .first("n"),
    11,
  );
  await db.prepare("UPDATE chat_threads SET updated_at=1 WHERE id=?").bind(meta.threadId).run();
  await db
    .prepare("UPDATE chat_messages SET updated_at=1 WHERE thread_id=?")
    .bind(meta.threadId)
    .run();
  await worker.scheduled({ cron: "17 3 * * *" });
  const bucket = await mf.getR2Bucket("ARCHIVE_BUCKET");
  const { objects } = await bucket.list({ prefix: "archives/" });
  assert.equal(objects.length, 1);
  const archived = await bucket.get(objects[0].key);
  const record = await gunzipJson(archived.body);
  assert.equal(record.kind, "thread");
  assert.equal(record.thread.id, meta.threadId);
  assert.equal(record.thread.generated_title, "Арифметика");
  assert.equal(
    await db.prepare("SELECT id FROM usage_runs WHERE thread_id=?").bind(meta.threadId).first(),
    null,
  );
  assert.ok(record.runs.some((run) => run.id === meta.runId));
  assert.ok(record.messages.every((message) => !("agent_items_json" in message)));
  assert.deepEqual(
    record.messages.map((message) => message.content_tex),
    [frame.text, text, "Объясни подробнее", text],
  );
  assert.equal(
    await db.prepare("SELECT id FROM chat_threads WHERE id=?").bind(meta.threadId).first(),
    null,
  );

  // One scheduled event drains both a multi-page conversation and a queue of short threads.
  await db
    .prepare(
      "INSERT INTO chat_threads(id,title,browser_id,created_at,updated_at) VALUES ('test-long','Long','b',1,1)",
    )
    .run();
  const shortIds = Array.from({ length: 8 }, (_, n) => `test-short-${n}`);
  await db.batch(
    shortIds.map((id) =>
      db
        .prepare(
          "INSERT INTO chat_threads(id,title,browser_id,created_at,updated_at) VALUES (?,'Short','b',2,2)",
        )
        .bind(id),
    ),
  );
  await db
    .prepare(`WITH RECURSIVE seq(n) AS (VALUES (1) UNION ALL SELECT n+1 FROM seq WHERE n<113)
    INSERT INTO chat_messages(id,thread_id,seq,role,status,content_tex,course,doc_id,created_at,updated_at)
    SELECT 'long-' || n,'test-long',n,'user','done','Message ' || n,'','',1,1 FROM seq`)
    .run();
  await worker.scheduled({ cron: "17 3 * * *" });
  const backlog = () =>
    db.prepare("SELECT count(*) AS n FROM chat_threads WHERE id LIKE 'test-%'").first("n");
  for (let attempt = 0; attempt < 100 && (await backlog()); attempt++) {
    await delay(100);
  }
  assert.equal(
    await backlog(),
    0,
    "one cron trigger and its alarms should drain the archive queue",
  );
  const archivedIds = [];
  const listed = await bucket.list({ prefix: "archives/" });
  for (const { key } of listed.objects) {
    const object = await bucket.get(key);
    const row = await gunzipJson(object.body);
    if (row.thread.id === "test-long") {
      assert.equal(row.kind, "thread_manifest");
    }
    archivedIds.push(row.thread.id);
  }
  assert.deepEqual(
    archivedIds.toSorted(byText),
    [meta.threadId, "test-long", ...shortIds].toSorted(byText),
  );
  // No old threads to archive. Replay alone must keep scheduling alarms.
  await db
    .prepare(
      "INSERT INTO chat_threads(id,title,browser_id,created_at,updated_at) VALUES ('active','New','b',1,?)",
    )
    .bind(Date.now())
    .run();
  await db
    .prepare(`WITH RECURSIVE seq(n) AS (VALUES (1) UNION ALL SELECT n+1 FROM seq WHERE n<208)
    INSERT INTO chat_messages(id,thread_id,seq,role,status,content_tex,course,doc_id,created_at,updated_at,agent_items_json)
    SELECT 'reply-' || n,'active',n,'assistant','done','Visible','','',1,1,'[]' FROM seq`)
    .run();
  const pending = () =>
    db
      .prepare(
        "SELECT count(*) AS n FROM chat_messages WHERE thread_id='active' AND agent_items_json IS NOT NULL",
      )
      .first("n");
  await worker.scheduled({ cron: "17 3 * * *" });
  for (let attempt = 0; attempt < 120 && (await pending()); attempt++) {
    await delay(100);
  }
  assert.equal(await pending(), 0);
  assert.equal(
    await db
      .prepare(
        "SELECT count(*) AS n FROM chat_messages WHERE thread_id='active' AND content_tex='Visible'",
      )
      .first("n"),
    208,
  );
  // eslint-disable-next-line no-console -- the script reports its own success
  console.log("workerd chat integration passed");
} finally {
  gate.resolve();
  await mf.dispose();
  await rm(directory, { recursive: true, force: true });
}
