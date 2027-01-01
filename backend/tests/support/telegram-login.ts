import type { TrackedD1 } from "../../src/db";
import type { FetchLike } from "../../src/types";

import { issueLoginCode } from "../../src/telegram/code-repo";

const CHROME_WINDOWS_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36";

export const noopFetch: FetchLike = async () => {
  await Promise.resolve();
  return Response.json({ ok: true, result: {} });
};

export function codeLoginRequest(browserToken?: string, ip = "198.51.100.10"): Request {
  return new Request("https://hse-api.nalinor.dev/v1/auth/telegram-code", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(browserToken !== undefined && { "X-Browser-Token": browserToken }),
      "CF-Connecting-IP": ip,
      "User-Agent": CHROME_WINDOWS_UA,
    },
  });
}

const commands = { count: 0 };

/** Issues a code the way a new /start of this account does. */
export async function giveCode(
  db: TrackedD1,
  secret: string,
  {
    telegramId,
    telegramName,
    nowMs,
    generateCode,
  }: { telegramId: number; telegramName: string; nowMs: number; generateCode: () => string },
): Promise<string> {
  commands.count += 1;
  const result = await issueLoginCode(db, secret, {
    command: { messageId: commands.count, telegramId, telegramName },
    nowMs,
    generateCode,
  });
  if (result.kind !== "issued") {
    throw new Error(`Expected a code, got ${result.kind}`);
  }
  return result.code;
}
