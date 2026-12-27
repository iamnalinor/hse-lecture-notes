import { expect, test } from "bun:test";

import { telegramKeysFor } from "../../src/auth/telegram-jwks";

const key = (kid: string) => ({ kid, kty: "RSA", n: "n", e: "AQAB" });
const document = (...kids: string[]) => Response.json({ keys: kids.map((kid) => key(kid)) });

/** Answers in turn; records the calls. */
const telegram = (...responses: (Error | Response)[]) => {
  const calls: string[] = [];
  const fetchImpl = async (url: string): Promise<Response> => {
    await Promise.resolve();
    calls.push(url);
    const next = responses.shift();
    if (next === undefined) {
      throw new Error("no answer left");
    }
    if (next instanceof Error) {
      throw next;
    }
    return next;
  };
  return { calls, fetchImpl: fetchImpl as unknown as typeof fetch };
};

const MINUTE = 60_000;

test("a document without keys is refused and not cached", async () => {
  const { calls, fetchImpl } = telegram(
    Response.json({ keys: "not a list" }),
    Response.json({ error: "nope" }),
    document("k1"),
  );
  const ask = async () =>
    await telegramKeysFor(undefined, "https://jwks.test/bad", { fetchImpl, nowMs: 0 });
  await expect(ask()).rejects.toThrow("not a key document");
  await expect(ask()).rejects.toThrow("not a key document");
  expect((await ask()).keys).toEqual([key("k1")]);
  expect(calls).toHaveLength(3);
});

test.each([
  ["offline", new Error("Telegram is down"), "Telegram is down"],
  ["empty-modulus", Response.json({ keys: [{ ...key("k1"), n: "" }] }), "not a key document"],
])(
  "a failed early refresh (%s) keeps the copy that is still valid",
  async (reason, failure, message) => {
    const url = `https://jwks.test/refresh/${reason}`;
    const { calls, fetchImpl } = telegram(document("k1"), failure, document("k1", "k2"));
    const options = (nowMs: number) => ({ fetchImpl, nowMs });
    expect(await telegramKeysFor("k1", url, options(0))).toEqual({ keys: [key("k1")] });

    // An unknown key two minutes later asks for a newer copy, and the refresh fails.
    await expect(telegramKeysFor("k2", url, options(2 * MINUTE))).rejects.toThrow(message);
    expect(calls).toHaveLength(2);
    // The known key still works, and the unknown one does not fetch again inside the interval.
    expect(await telegramKeysFor("k1", url, options(2 * MINUTE + 1000))).toEqual({
      keys: [key("k1")],
    });
    expect(await telegramKeysFor("k2", url, options(2 * MINUTE + 1000))).toEqual({
      keys: [key("k1")],
    });
    expect(calls).toHaveLength(2);
    // After the interval the refresh is tried again.
    expect(await telegramKeysFor("k2", url, options(3 * MINUTE + 2000))).toEqual({
      keys: [key("k1"), key("k2")],
    });
    expect(calls).toHaveLength(3);
  },
);

test("a copy past its lifetime that cannot be renewed is dropped", async () => {
  const url = "https://jwks.test/stale";
  const { calls, fetchImpl } = telegram(
    document("k1"),
    new Error("Telegram is down"),
    document("k2"),
  );
  const options = (nowMs: number) => ({ fetchImpl, nowMs });
  expect(await telegramKeysFor("k1", url, options(0))).toEqual({ keys: [key("k1")] });
  await expect(telegramKeysFor("k1", url, options(11 * MINUTE))).rejects.toThrow(
    "Telegram is down",
  );
  expect(await telegramKeysFor("k1", url, options(11 * MINUTE))).toEqual({ keys: [key("k2")] });
  expect(calls).toHaveLength(3);
});
