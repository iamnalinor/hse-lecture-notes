import { afterEach, expect, it, vi } from "vitest";

import { ensureBrowserAllowance } from "#web/api/chat/access.ts";
import { fetchChatThread } from "#web/api/chat/client.ts";
import { expireSession, readStoredAuth } from "#web/api/chat/storage.ts";

import { seedChatAuth } from "../../support/chat-auth.ts";

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});
const identity = { browserToken: "b", sessionToken: "old", user: { id: 1, name: "One" } };
const history = { thread: null, threads: [], requestedThreadMissing: true };

it("reads history again with renewed credentials for the same account", async () => {
  seedChatAuth(identity);
  const slow = Promise.withResolvers<Response>();
  const fetcher = vi
    .fn<typeof fetch>()
    .mockReturnValueOnce(slow.promise)
    .mockResolvedValueOnce(Response.json(history));
  vi.stubGlobal("fetch", fetcher);
  const request = fetchChatThread("chosen");
  seedChatAuth({ sessionToken: "renewed" });
  slow.resolve(Response.json(history));
  expect(await request).toMatchObject(history);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(new Headers(fetcher.mock.calls[1]?.[1]?.headers).get("X-Session-Token")).toBe("renewed");
});

it("ends an expired session on a history read", async () => {
  seedChatAuth({ ...identity, allowanceToken: "pass", allowanceExpiresAt: Date.now() + 1_200_000 });
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json({ code: "session_expired" }, { status: 401 })),
  );
  await expect(fetchChatThread("chosen")).rejects.toThrow("session_expired");
  expect(readStoredAuth().sessionToken).toBeNull();
  expect(
    await ensureBrowserAllowance({
      getContainer: () => null,
      onInteractiveOpen: vi.fn(),
      onInteractiveClose: vi.fn(),
    }),
  ).toMatchObject({ allowanceToken: "pass" });
  expect(fetch).toHaveBeenCalledOnce();
});

it.each([
  [404, { code: "thread_not_found", message: "Беседа не найдена." }, "Беседа не найдена."],
  [500, {}, "HTTP 500"],
])("says why the server refused to give a thread: %s", async (status, body, reason) => {
  seedChatAuth(identity);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(body, { status })));
  await expect(fetchChatThread("chosen")).rejects.toThrow(reason);
});

it("rejects a thread in an unknown format instead of passing it for a missing one", async () => {
  seedChatAuth(identity);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ threads: "none" })));
  await expect(fetchChatThread("chosen")).rejects.toMatchObject({ name: "ZodError" });
});

it("discards a response after a different account signs in without retrying its thread ID", async () => {
  seedChatAuth(identity);
  const slow = Promise.withResolvers<Response>();
  const fetcher = vi.fn<typeof fetch>().mockReturnValueOnce(slow.promise);
  vi.stubGlobal("fetch", fetcher);
  const request = fetchChatThread("chosen");
  seedChatAuth({ user: { id: 2, name: "Two" }, sessionToken: "second" });
  slow.resolve(Response.json(history));
  expect(await request).toBeNull();
  expect(fetcher).toHaveBeenCalledOnce();
});

it("ignores an expired session after a different sign-in", async () => {
  seedChatAuth({ ...identity, sessionToken: "renewed" });
  await expireSession("old");
  expect(readStoredAuth().sessionToken).toBe("renewed");
});
