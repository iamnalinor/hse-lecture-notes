import type { TrackedD1 } from "../db";

import { resolveBrowserToken, verifyActiveSession } from "../auth/session";
import { accountHints } from "./account";
import {
  type AllowanceOptions,
  type AllowanceResult,
  type BrowserCall,
  handleBrowserAllowance,
} from "./route";

export type { AllowanceOptions, AllowanceResult } from "./route";
export type AllowanceRequestBody = BrowserCall["body"] & { sessionToken?: string };

/** Already open pages expect the account in the Turnstile response. */
export async function handleAllowance(
  {
    db,
    body,
    env,
    request,
  }: Omit<BrowserCall, "body"> & { readonly db: TrackedD1; readonly body: AllowanceRequestBody },
  options: AllowanceOptions = {},
): Promise<AllowanceResult> {
  const { sessionToken, ...proof } = body;
  const result = await handleBrowserAllowance({ body: proof, env, request }, options);
  if (result.status !== 200) {
    return result;
  }
  const browser = await resolveBrowserToken(env.BROWSER_TOKEN_SECRET, result.body.browserToken);
  if (browser.status !== "ok") {
    throw new Error("Invalid issued browser token");
  }
  const session = await verifyActiveSession(env, sessionToken, browser.browserId, options.nowMs);
  const hints = await accountHints(db, session);
  return { ...result, body: { ...result.body, ...hints } };
}
