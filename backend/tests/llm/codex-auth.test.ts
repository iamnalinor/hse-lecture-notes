import { describe, expect, test } from "bun:test";

import { encryptJsonAesGcm } from "../../src/crypto";
import { TrackedD1 } from "../../src/db";
import { CodexAuthError, getValidCodexCredentials } from "../../src/llm/codex-auth";
import { answering } from "../support/async";
import { SqliteD1Shim } from "../support/d1";
import { makeTestEnv } from "../support/env";

describe("codex-auth", () => {
  test("OAuth refresh uses CAS version bump and marks needs_reauth on invalid_grant", async () => {
    await Promise.resolve();
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = makeTestEnv(shim.asD1());

    const seedEnc = await encryptJsonAesGcm(env.CODEX_CREDENTIALS_ENCRYPTION_KEY, {
      accessToken: "",
      refreshToken: "old_rt",
      accountId: "acc_1",
      expiresAt: 0,
    });
    await db.run(
      db
        .prepare(
          "INSERT INTO codex_credentials (id, version, encrypted_payload, status, lease_owner, lease_until, updated_at) VALUES (1, 1, ?, 'ok', NULL, 0, 100)",
        )
        .bind(seedEnc),
    );

    let redirectMode: RequestInit["redirect"];
    await expect(
      getValidCodexCredentials(env, db, {
        now: () => 1_000_000,
        fetchImpl: answering((_input, init) => {
          redirectMode = init?.redirect;
          return new Response("invalid_grant", {
            status: 307,
            headers: { location: "https://redirect.invalid/" },
          });
        }),
      }),
    ).rejects.toMatchObject({ code: "oauth_unavailable" });
    expect(redirectMode).toBe("manual");
    expect(
      await db.first(db.prepare("SELECT version, status, lease_owner FROM codex_credentials")),
    ).toEqual({ version: 1, status: "ok", lease_owner: null });

    const refreshed = await getValidCodexCredentials(env, db, {
      now: () => 1_000_000,
      fetchImpl: answering(() =>
        Response.json({ access_token: "new_at", refresh_token: "new_rt", expires_in: 3600 }),
      ),
    });
    expect(refreshed.accessToken).toBe("new_at");
    expect(refreshed.refreshToken).toBe("new_rt");

    const rowAfter = await db.first<{ version: number; status: string }>(
      db.prepare("SELECT version, status FROM codex_credentials WHERE id = 1"),
    );
    expect(rowAfter).toEqual({ version: 2, status: "ok" });

    // A malformed rotation must not overwrite the working refresh token.
    const kept = await getValidCodexCredentials(env, db, {
      forceRefresh: true,
      now: () => 1_000_000,
      fetchImpl: answering(() => Response.json({ access_token: "new_at", refresh_token: false })),
    });
    expect(kept.refreshToken).toBe("new_rt");

    let clock = 1_000_000;
    await expect(
      getValidCodexCredentials(env, db, {
        forceRefresh: true,
        now: () => clock,
        fetchImpl: answering(() => {
          clock += 30_000;
          return Response.json({ error: "invalid_grant" }, { status: 400 });
        }),
      }),
    ).rejects.toMatchObject({ code: "oauth_unavailable" });
    expect(
      await db.first(db.prepare("SELECT version, status, lease_owner FROM codex_credentials")),
    ).toEqual({ version: 3, status: "ok", lease_owner: null });

    const late = await getValidCodexCredentials(env, db, {
      forceRefresh: true,
      now: () => clock,
      fetchImpl: async () => {
        clock += 30_000;
        // A second owner tried the old token before the first response arrived.
        await db.run(
          db.prepare("UPDATE codex_credentials SET status = 'needs_reauth', lease_owner = NULL"),
        );
        return Response.json({ access_token: "rotated", refresh_token: "rotated_rt" });
      },
    });
    expect(late.refreshToken).toBe("rotated_rt");
    expect(await db.first(db.prepare("SELECT version, status FROM codex_credentials"))).toEqual({
      version: 4,
      status: "ok",
    });

    // Force refresh returning invalid_grant -> marks needs_reauth & sends owner alert
    let wasAlerted = false;
    await expect(
      getValidCodexCredentials(env, db, {
        forceRefresh: true,
        now: () => 2_000_000,
        fetchImpl: answering((url) => {
          if (new Request(url).url.includes("api.telegram.org")) {
            wasAlerted = true;
            return Response.json({ ok: true });
          }
          return Response.json({ error: "invalid_grant" }, { status: 400 });
        }),
      }),
    ).rejects.toBeInstanceOf(CodexAuthError);

    expect(wasAlerted).toBe(true);
    const rowReauth = await db.first<{ status: string }>(
      db.prepare("SELECT status FROM codex_credentials WHERE id = 1"),
    );
    expect(rowReauth?.status).toBe("needs_reauth");
  });
});
