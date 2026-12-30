/* eslint-disable sonarjs/no-hardcoded-ip -- testing the official Telegram webhook IPv4 CIDR boundaries */
import { describe, expect, test } from "bun:test";

import { TrackedD1 } from "../../src/db";
import {
  deriveWebhookSecret,
  isAuthorizedTelegramWebhook,
  isTelegramWebhookIp,
  isValidWebhookSecret,
} from "../../src/telegram/webhook-auth";
import { handleTelegramWebhook } from "../../src/telegram/webhook-route";
import { SqliteD1Shim } from "../support/d1";
import { makeTestEnv } from "../support/env";

const BOT_TOKEN = "123456:test_bot_token";

describe("Telegram webhook authentication", () => {
  test("verifies derived HMAC-SHA256 secret in constant time and fails closed", async () => {
    const validSecret = await deriveWebhookSecret(BOT_TOKEN);
    expect(validSecret).toMatch(/^[0-9a-f]{64}$/u);
    expect(validSecret).not.toContain(":");
    expect(validSecret).not.toContain(BOT_TOKEN);

    expect(await isValidWebhookSecret(BOT_TOKEN, validSecret)).toBe(true);
    expect(await isValidWebhookSecret(BOT_TOKEN, null)).toBe(false);
    expect(await isValidWebhookSecret(BOT_TOKEN, "")).toBe(false);
    expect(await isValidWebhookSecret(BOT_TOKEN, "not-hex")).toBe(false);
    const flipped = `${validSecret.slice(0, -1)}${validSecret.endsWith("0") ? "1" : "0"}`;
    expect(await isValidWebhookSecret(BOT_TOKEN, flipped)).toBe(false);
    expect(await isValidWebhookSecret("", validSecret)).toBe(false);
    expect(await isValidWebhookSecret(undefined, validSecret)).toBe(false);
  });

  test("allows only Telegram IPv4 subnets and rejects foreign IPv4, IPv6, and missing IPs", () => {
    // Allowed boundaries: 149.154.160.0/20 and 91.108.4.0/22
    for (const ip of [
      "149.154.160.0",
      "149.154.167.42",
      "149.154.175.255",
      "91.108.4.0",
      "91.108.5.10",
      "91.108.7.255",
    ]) {
      expect(isTelegramWebhookIp(ip)).toBe(true);
    }

    for (const ip of [
      null,
      undefined,
      "",
      "149.154.159.255",
      "149.154.176.0",
      "91.108.3.255",
      "91.108.8.0",
      "203.0.113.7",
      "2001:db8::1",
      "::ffff:149.154.160.1",
      "garbage",
    ]) {
      expect(isTelegramWebhookIp(ip)).toBe(false);
    }
  });

  test("rejects unauthenticated requests before reading the request body", async () => {
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = makeTestEnv(shim.asD1());
    const validSecret = await deriveWebhookSecret(BOT_TOKEN);

    const cases: { name: string; headers: Record<string, string> }[] = [
      { name: "missing secret", headers: { "CF-Connecting-IP": "149.154.160.10" } },
      {
        name: "wrong secret",
        headers: {
          "CF-Connecting-IP": "149.154.160.10",
          "X-Telegram-Bot-Api-Secret-Token": "0".repeat(64),
        },
      },
      {
        name: "foreign IP",
        headers: {
          "CF-Connecting-IP": "203.0.113.5",
          "X-Telegram-Bot-Api-Secret-Token": validSecret,
        },
      },
      {
        name: "IPv6 address",
        headers: {
          "CF-Connecting-IP": "2001:db8::1",
          "X-Telegram-Bot-Api-Secret-Token": validSecret,
        },
      },
      {
        name: "missing IP",
        headers: { "X-Telegram-Bot-Api-Secret-Token": validSecret },
      },
    ];

    for (const item of cases) {
      let didReadBody = false;
      const body = new ReadableStream<Uint8Array>(
        {
          pull() {
            didReadBody = true;
            throw new Error("Body must not be read before auth succeeds");
          },
        },
        { highWaterMark: 0 },
      );
      const request = new Request("https://hse-api.nalinor.dev/v1/telegram/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...item.headers },
        body,
      });
      expect(await isAuthorizedTelegramWebhook(env.TELEGRAM_BOT_TOKEN, request)).toBe(false);
      const res = await handleTelegramWebhook({ env, db, request });
      expect(res.status, item.name).toBe(403);
      expect(request.bodyUsed, item.name).toBe(false);
      expect(didReadBody, item.name).toBe(false);
    }
  });
});
/* eslint-enable sonarjs/no-hardcoded-ip -- end of CIDR fixture test */
