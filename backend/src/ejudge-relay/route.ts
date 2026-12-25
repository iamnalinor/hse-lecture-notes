import type { Env } from "../types";

import { verifyCaptchaAllowance } from "../allowance/captcha";
import { readAllowanceCookie } from "../allowance/cookie";
import { hmacSignBase64Url } from "../crypto";
import { corsOrigin, jsonResponse } from "../http/cors";
import { clientIp } from "../http/ip-address";
import { logEvent } from "../logger";
import { rateLimitHeaders } from "../rate-limit/limiter";
import { networkKey } from "../rate-limit/network-key";
import { checkVisitorLimits } from "../rate-limit/visitor-limits";
import { RELAY_PATH_PREFIX, relayTarget } from "./target";

type RelayEnv = Pick<
  Env,
  | "ALLOWANCE_JWT_SECRET"
  | "ALLOWED_ORIGINS"
  | "EJUDGE_RELAY_TARGETS"
  | "RELAY_RATE_LIMIT_PER_BROWSER"
  | "RELAY_RATE_LIMIT_PER_NETWORK"
>;

function refuse(status: number, reason: string, headers?: Headers): Response {
  logEvent("warn", "ejudge_relay_refused", { reason });
  return new Response(null, { status, headers });
}

function refuseTarget(target: null | undefined): Response {
  return target === undefined ? refuse(503, "relay_unconfigured") : refuse(403, "target");
}

async function checkRequest(request: Request, env: RelayEnv): Promise<null | Response> {
  if (request.method !== "GET") {
    return refuse(400, "upgrade_required");
  }
  const upgrade = request.headers.get("Upgrade");
  if (upgrade === null && new URL(request.url).pathname === RELAY_PATH_PREFIX) {
    return await relayAllowanceStatus(request, env);
  }
  if (upgrade?.toLowerCase() !== "websocket") {
    return refuse(400, "upgrade_required");
  }
  if (corsOrigin(request, env) === null) {
    return refuse(403, "origin");
  }
  return null;
}

/** Browsers hide Upgrade failures. Only the site may check the cookie, without opening a socket. */
async function relayAllowanceStatus(request: Request, env: RelayEnv): Promise<Response> {
  const allowedOrigin = corsOrigin(request, env);
  if (allowedOrigin === null) {
    return jsonResponse(403, { code: "forbidden_origin" }, { allowedOrigin });
  }
  const allowance = await verifyCaptchaAllowance(env, readAllowanceCookie(request));
  return allowance === null
    ? jsonResponse(401, { code: "relay_allowance_required" }, { allowedOrigin })
    : jsonResponse(200, { ok: true }, { allowedOrigin });
}

export async function handleRelay(
  request: Request,
  env: RelayEnv,
  open: (target: SocketAddress, networkHash: string) => Response,
): Promise<Response> {
  try {
    const error = await checkRequest(request, env);
    if (error !== null) {
      return error;
    }
    const allowance = await verifyCaptchaAllowance(env, readAllowanceCookie(request));
    if (allowance === null) {
      return refuse(401, "allowance");
    }
    const ip = clientIp(request);
    const limit = await checkVisitorLimits(
      {
        perBrowser: env.RELAY_RATE_LIMIT_PER_BROWSER,
        perNetwork: env.RELAY_RATE_LIMIT_PER_NETWORK,
      },
      { browserId: allowance.browserId, ip },
    );
    if (!limit.allowed) {
      return refuse(429, limit.scope ?? "rate_limit", rateLimitHeaders(limit.retryAfterSec));
    }
    const target = relayTarget(new URL(request.url), env.EJUDGE_RELAY_TARGETS);
    return target === null || target === undefined
      ? refuseTarget(target)
      : open(
          target,
          await hmacSignBase64Url(env.ALLOWANCE_JWT_SECRET, `relay-network/${networkKey(ip)}`),
        );
  } catch {
    // Binding and socket errors may quote a request URL or address.
    return refuse(503, "relay_unavailable");
  }
}
