import type { TrackedD1 } from "../db";
import type { Env } from "../types";

import { INVALID_JSON_MESSAGE } from "../http/public-error";
import { readBoundedJson } from "../http/request-json";
import { handleTelegramWebhookInstall } from "./install-route";
import { handleTelegramCodeAvailability, handleTelegramCodeLogin } from "./login-route";
import { handleTelegramWebhook } from "./webhook-route";

export type RouteResponse = {
  status: number;
  body: Record<string, unknown>;
  headers?: Headers;
};

/** Handles Telegram code login and bot webhook endpoints; returns null if path/method do not match. */
export async function routeTelegramEndpoints(context: {
  env: Env;
  database: () => TrackedD1;
  request: Request;
  pathname: string;
  defer: (work: Promise<unknown>) => void;
}): Promise<null | RouteResponse> {
  const { env, database, request, pathname, defer } = context;
  if (pathname === "/v1/auth/telegram-code" && request.method === "GET") {
    return await handleTelegramCodeAvailability(env, database());
  }
  if (pathname === "/v1/auth/telegram-code" && request.method === "POST") {
    const body = await readBoundedJson(request);
    return body === null
      ? { status: 400, body: { code: "invalid_json", message: INVALID_JSON_MESSAGE } }
      : await handleTelegramCodeLogin({ env, db: database(), request, body }, { defer });
  }
  if (pathname === "/v1/telegram/webhook" && request.method === "POST") {
    return await handleTelegramWebhook({ env, db: database(), request });
  }
  if (pathname === "/v1/telegram/webhook/install" && request.method === "POST") {
    return await handleTelegramWebhookInstall(env, database());
  }
  return null;
}
