import type { Env } from "../types";

import { readAllowanceCookie } from "../allowance-cookie";
import { verifyCaptchaAllowance } from "../captcha-allowance";
import { corsOrigin } from "../cors";
import { hmacSignBase64Url } from "../crypto";
import { clientIp } from "../ip-address";
import { logEvent } from "../logger";
import { rateLimitHeaders } from "../rate-limit/limiter";
import { networkKey } from "../rate-limit/network-key";
import { checkWsLimits } from "../rate-limit/ws-limits";
import { relayTarget } from "./target";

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

function upgradeError(request: Request, env: RelayEnv): null | Response {
  if (request.method !== "GET" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return refuse(400, "upgrade_required");
  }
  if (corsOrigin(request, env) === null) {
    return refuse(403, "origin");
  }
  return null;
}

export async function handleRelay(
  request: Request,
  env: RelayEnv,
  open: (target: SocketAddress, networkHash: string) => Response,
): Promise<Response> {
  try {
    const error = upgradeError(request, env);
    if (error !== null) {
      return error;
    }
    const allowance = await verifyCaptchaAllowance(env, readAllowanceCookie(request));
    if (allowance === null) {
      return refuse(401, "allowance");
    }
    const ip = clientIp(request);
    const limit = await checkWsLimits(env, { browserId: allowance.browserId, ip });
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
