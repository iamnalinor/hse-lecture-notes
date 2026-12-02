import { afterEach, expect, it, vi } from "vitest";

import { fetchChatThread } from "#web/api/chat/client.ts";
import { readPageThread, readStoredAuth, savePageThread } from "#web/api/chat/storage.ts";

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

it("ends an expired session while preserving the account's selected thread", async () => {
  seedChatAuth(identity);
  savePageThread("1", "chosen");
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json({ code: "session_expired" }, { status: 401 })),
  );
  expect(await fetchChatThread("chosen")).toBeNull();
  expect(readStoredAuth().sessionToken).toBeNull();
  expect(readPageThread("1")).toBe("chosen");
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
