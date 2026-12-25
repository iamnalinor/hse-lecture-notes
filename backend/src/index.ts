import type { Env } from "./types";

import { HOMEWORK_CRON } from "./aiya/runner";
import { ALLOWANCE_COOKIE_PATH } from "./allowance/cookie";
import { handleAllowance } from "./allowance/route";
import { handleTelegramLogin, resolveBrowserToken, verifyActiveSession } from "./auth/session";
import { DAILY_ARCHIVER } from "./chat/runner";
import { postMessage } from "./chat/send-route";
import { handleGetThread } from "./chat/thread-route";
import { randomToken } from "./crypto";
import { TrackedD1 } from "./db";
import { defined } from "./defined";
import { openRelay } from "./ejudge-relay/pump";
import { handleRelay } from "./ejudge-relay/route";
import { RELAY_PATH_PREFIX } from "./ejudge-relay/target";
import { handleGrades } from "./grades/route";
import { corsOrigin, jsonResponse, withCorsHeaders } from "./http/cors";
import { classifyError } from "./http/public-error";
import { readBoundedJson } from "./http/request-json";
import { logEvent } from "./logger";
import { scheduleVerification } from "./ops/frontend-verification";
import { settled } from "./promises";
import { readRunAfterExpiry } from "./quotas/finalize";
import { readRunStatus } from "./quotas/usage-repo";
import { isNonEmpty } from "./text";

function extractSessionToken(request: Request): null | string {
  const headerTok = request.headers.get("X-Session-Token");
  if (isNonEmpty(headerTok)) {
    return headerTok.trim();
  }
  const auth = request.headers.get("Authorization");
  return isNonEmpty(auth) && auth.startsWith("Bearer ") ? auth.slice(7).trim() : null;
}

/**
GET /v1/runs/:runId/status
Compact recovery status check: 1 PK read + owner verification, NO budget/quota recomputation.
*/
async function handleRunRequest(
  env: Env,
  db: TrackedD1,
  request: Request,
  runId: string,
  action: "status" | "stop",
): Promise<{ status: number; body: Record<string, unknown> }> {
  const btCheck = await resolveBrowserToken(
    env.BROWSER_TOKEN_SECRET,
    request.headers.get("X-Browser-Token"),
  );

  if (btCheck.status === "missing") {
    return { status: 401, body: { code: "unauthorized", message: "Browser token required" } };
  }
  const session = await verifyActiveSession(env, extractSessionToken(request), btCheck.browserId);

  const run = await readRunStatus(db, runId);

  if (run === null) {
    return { status: 404, body: { code: "run_not_found", message: "Run not found" } };
  }

  const isRunOwner =
    run.telegram_id === null
      ? run.browser_id === btCheck.browserId
      : run.telegram_id === session?.telegramId;

  if (!isRunOwner) {
    return { status: 403, body: { code: "forbidden", message: "Not owner of run" } };
  }

  if (action === "stop") {
    if (run.status === "running") {
      await env.CHAT_RUNNER.get(env.CHAT_RUNNER.idFromName(run.id)).stopMessage();
    }
    return { status: 204, body: {} };
  }

  const nowMs = Date.now();
  const current =
    run.status === "running" && run.expires_at < nowMs
      ? await readRunAfterExpiry(db, run, nowMs)
      : run;
  if (current === null) {
    return { status: 404, body: { code: "run_not_found", message: "Run not found" } };
  }

  return {
    status: 200,
    body: {
      runId: run.id,
      status: current.status,
      expiresAt: current.expires_at,
      assistantMessageId: run.assistant_message_id,
      threadId: run.thread_id,
    },
  };
}

function configurationError(env: Env): null | string {
  for (const name of [
    "TELEGRAM_CLIENT_ID",
    "BROWSER_TOKEN_SECRET",
    "ALLOWANCE_JWT_SECRET",
    "TURNSTILE_SECRET_KEY",
  ] as const) {
    // A deployment may lack a secret whatever the type says.
    if (!isNonEmpty((env as Partial<Env>)[name]?.trim())) {
      return `Required Worker secret ${name} is missing or empty`;
    }
  }
  return providerKeyError(env);
}

/** The default provider needs its key; an unknown `LLM_PROVIDER` is reported when it is used. */
function providerKeyError(env: Env): null | string {
  const provider = env.LLM_PROVIDER?.trim() ?? "";
  const names: Partial<Record<string, "ANTHROPIC_API_KEY" | "OPENAI_API_KEY">> = {
    "": "OPENAI_API_KEY",
    openai: "OPENAI_API_KEY",
    anthropic: "ANTHROPIC_API_KEY",
  };
  const name = names[provider];
  return name === undefined || isNonEmpty(env[name]?.trim())
    ? null
    : `Required Worker secret ${name} is missing or empty`;
}

function logLevelFor(status: number): "error" | "info" | "warn" {
  if (status >= 500) {
    return "error";
  }
  return status >= 400 ? "warn" : "info";
}

export default {
  scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    if (controller.cron === HOMEWORK_CRON) {
      const ns = env.HOMEWORK_SYNC;
      ctx.waitUntil(ns.get(ns.idFromName("aiya")).poll(controller.scheduledTime));
      const grades = env.GRADES_SYNC;
      ctx.waitUntil(grades.get(grades.idFromName("all")).poll());
      ctx.waitUntil(scheduleVerification(env, fetch));
      return;
    }
    if (controller.cron !== "17 3 * * *") {
      return;
    }
    const error = configurationError(env);
    if (isNonEmpty(error)) {
      throw new Error(error);
    }
    // Delegate immediately to SQLite-backed DO (30s CPU budget instead of 10ms Free Cron limit)
    const stub = env.CHAT_RUNNER.get(env.CHAT_RUNNER.idFromName(DAILY_ARCHIVER));
    ctx.waitUntil(stub.runDailyArchive());
  },

  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const isMessage = url.pathname === "/v1/messages";
    const runRoute = /^\/v1\/runs\/([\w-]+)\/(status|stop)$/.exec(url.pathname);
    const chatError = isMessage || runRoute?.[2] === "stop" ? { type: "error" } : {};
    const error = configurationError(env);
    if (isNonEmpty(error)) {
      logEvent("error", "configuration_error", { message: error });
      return jsonResponse(
        503,
        { ...chatError, code: "configuration_error", message: error },
        { allowedOrigin: corsOrigin(request, env) },
      );
    }
    const allowedOrigin = corsOrigin(request, env);

    // CORS preflight
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: withCorsHeaders(new Headers(), allowedOrigin),
      });
    }
    if (url.pathname.startsWith(RELAY_PATH_PREFIX)) {
      // Even malformed relay URLs stay outside the general HTTP path and exception logs.
      return await handleRelay(request, env, openRelay);
    }

    // Health check
    if (url.pathname === "/v1/health" && request.method === "GET") {
      return jsonResponse(200, { ok: true, service: "hse-lecture-notes-api" }, { allowedOrigin });
    }

    // Enforce Origin on mutating endpoints when browser sends Origin header
    const origin = request.headers.get("Origin");
    if (isNonEmpty(origin) && !isNonEmpty(allowedOrigin)) {
      return jsonResponse(
        403,
        { ...chatError, code: "forbidden_origin", message: "Origin not allowed" },
        { allowedOrigin: null },
      );
    }

    if (
      isMessage &&
      request.method === "GET" &&
      request.headers.get("Upgrade")?.toLowerCase() === "websocket"
    ) {
      // Already-open pages use the old protocol. Send one actionable frame at the edge.
      const { 0: client, 1: server } = new WebSocketPair();
      server.accept();
      server.send(
        JSON.stringify({
          type: "error",
          code: "client_update_required",
          message:
            "Обнови страницу, чтобы отправить вопрос в чат. Перед обновлением скопируй текст вопроса.",
        }),
      );
      server.close(1000, "client_update_required");
      // Workers accept status 101 with a socket, unlike the standard `Response`.
      // eslint-disable-next-line unicorn/no-invalid-response-options -- see above
      return new Response(null, { status: 101, webSocket: client });
    }
    const db = new TrackedD1(env.DB);
    const reqId = `req_${randomToken(8)}`;
    const reqStart = Date.now();
    // Keep malformed relay-like paths out of HTTP logs as well.
    const logPath = url.pathname.startsWith(ALLOWANCE_COOKIE_PATH) ? undefined : url.pathname;
    const finish = (status: number, body: Record<string, unknown>, extra?: Headers): Response => {
      logEvent(logLevelFor(status), "http_request", {
        reqId,
        method: request.method,
        path: logPath,
        status,
        code: typeof body.code === "string" ? body.code : undefined,
        reason: typeof body.reason === "string" ? body.reason : undefined,
        durationMs: Date.now() - reqStart,
        ...db.telemetry.snapshot(),
      });
      return jsonResponse(status, body, { allowedOrigin, extra });
    };

    try {
      if (isMessage) {
        if (request.method !== "POST") {
          return finish(405, {
            ...chatError,
            code: "method_not_allowed",
            message: "Используй POST для отправки сообщения.",
          });
        }
        const admission = postMessage(env, db, request);
        // Complete the D1 reservation and its handoff even if the reader leaves before meta.
        ctx.waitUntil(settled(admission));
        const response = await admission;
        logEvent("info", "chat_admission_telemetry", {
          reqId,
          status: response.status,
          ...db.telemetry.snapshot(),
        });
        return new Response(response.body, {
          status: response.status,
          headers: withCorsHeaders(new Headers(response.headers), allowedOrigin),
        });
      }
      if (url.pathname === "/v1/auth/telegram" && request.method === "POST") {
        const body = await readBoundedJson(request);
        if (body === null) {
          return finish(400, { code: "invalid_json", message: "Invalid JSON body" });
        }
        const res = await handleTelegramLogin(env, db, request, body);
        return finish(res.status, res.body);
      }

      if (url.pathname === "/v1/allowance" && request.method === "POST") {
        const body = await readBoundedJson(request);
        if (body === null) {
          return finish(400, { code: "invalid_json", message: "Invalid JSON body" });
        }
        const text = (field: unknown): string | undefined =>
          typeof field === "string" ? field : undefined;
        const res = await handleAllowance({
          body: {
            turnstileToken: text(body.turnstileToken),
            sessionToken: text(body.sessionToken) ?? extractSessionToken(request) ?? undefined,
            browserToken: text(body.browserToken),
            fingerprint: text(body.fingerprint),
          },
          db,
          env,
          request,
        });
        // `Set-Cookie` with the allowance for the relay, or `Retry-After` on a rate limit.
        return finish(res.status, res.body, res.headers);
      }

      if (url.pathname === "/v1/grades" && request.method === "POST") {
        const body = await readBoundedJson(request);
        if (body === null) {
          return finish(400, { code: "invalid_json", message: "Invalid JSON body" });
        }
        const res = await handleGrades({ body, db, env, request });
        return finish(res.status, res.body, res.headers);
      }

      if (url.pathname === "/v1/thread" && request.method === "GET") {
        const res = await handleGetThread(env, db, request, url, extractSessionToken(request));
        return finish(res.status, res.body);
      }

      if (
        runRoute !== null &&
        ((runRoute[2] === "status" && request.method === "GET") ||
          (runRoute[2] === "stop" && request.method === "POST"))
      ) {
        const res = await handleRunRequest(env, db, request, defined(runRoute[1]), runRoute[2]);
        if (res.status === 204) {
          return new Response(null, {
            status: 204,
            headers: withCorsHeaders(new Headers(), allowedOrigin),
          });
        }
        return finish(res.status, { ...chatError, ...res.body });
      }

      return finish(404, { ...chatError, code: "not_found", message: "Endpoint not found" });
    } catch (error_) {
      logEvent("error", "http_unhandled_error", {
        reqId,
        method: request.method,
        path: logPath,
        durationMs: Date.now() - reqStart,
        message: error_ instanceof Error ? error_.message : String(error_),
        stack: error_ instanceof Error ? error_.stack?.slice(0, 600) : undefined,
        ...db.telemetry.snapshot(),
      });
      const failure = classifyError(error_);
      return jsonResponse(
        failure.status,
        { ...chatError, code: failure.code, message: failure.message, detail: failure.detail },
        { allowedOrigin },
      );
    }
  },
};

export { HomeworkSync } from "./aiya/runner";
export { ChatRunner } from "./chat/runner";
export { GradesSync } from "./grades/runner";
