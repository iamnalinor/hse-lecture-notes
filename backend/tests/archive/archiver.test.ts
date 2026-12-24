import { expect, test } from "bun:test";
import { gunzipSync } from "node:zlib";

import defaults from "../../policy.json";
import { type ArchiveStoragePort, runArchiveBatch } from "../../src/archive/archiver";
import { replayQuery } from "../../src/archive/replay";
import { TrackedD1 } from "../../src/db";
import { defined } from "../../src/defined";
import { loadPolicy } from "../../src/quotas/policy";
import { isNonEmpty } from "../../src/text";
import { answering } from "../support/async";
import { SqliteD1Shim } from "../support/d1";

const policy = { ...defaults, archiveEnabled: true };
/** The fields of an archive object the tests look at. */
type Archived = {
  kind: string;
  thread: { id: string };
  messages: { seq: number; content_tex: string; prompt_context_json: null | string }[];
  previousPart: null | string;
  runs?: { id: string }[];
};

const readArchive = (raw: Uint8Array) => JSON.parse(gunzipSync(raw).toString().trim()) as Archived;

function archiveFixture(count: number) {
  const shim = new SqliteD1Shim();
  shim.sqlite
    .query(
      "INSERT INTO chat_threads(id,title,browser_id,created_at,updated_at) VALUES ('old','Архив','b',1,1)",
    )
    .run();
  const insert =
    shim.sqlite.query(`INSERT INTO chat_messages(id,thread_id,seq,role,status,content_tex,
    course,doc_id,agent_items_json,prompt_context_json,created_at,updated_at)
    VALUES (?,'old',?,'assistant','done',?,'course','doc',?,?,1,1)`);
  for (let seq = 1; seq <= count; seq++) {
    insert.run(String(seq), seq, `Ответ ${seq}`, null, `prompt ${seq}`);
  }
  const objects = new Map<string, Uint8Array>();
  const storage: ArchiveStoragePort = {
    checkAccess: answering(() => undefined),
    async putIfAbsent(key, body) {
      await Promise.resolve();
      if (objects.has(key)) {
        return false;
      }
      objects.set(key, body);
      return true;
    },
    getBytes: answering((key) => objects.get(key) ?? null),
  };
  const remaining = () =>
    shim.sqlite.query("SELECT count(*) AS n FROM chat_messages").get() as { n: number };
  return { shim, db: new TrackedD1(shim.asD1()), objects, storage, remaining };
}

test("large archives resume verified pages across invocations and retain D1 on corruption", async () => {
  const { db, objects, storage, remaining } = archiveFixture(113);
  const read = storage.getBytes.bind(storage);
  storage.getBytes = async (key) => (objects.size === 2 ? new Uint8Array([0]) : await read(key));
  await expect(runArchiveBatch(db, storage, policy)).rejects.toThrow("checksum");
  expect(remaining()).toEqual({ n: 113 });

  storage.getBytes = read;
  expect((await runArchiveBatch(db, storage, policy)).threadsDeleted).toBe(0);
  expect(remaining()).toEqual({ n: 113 });
  for (let i = 0; i < 30 && remaining().n > 0; i++) {
    await runArchiveBatch(db, storage, policy);
  }
  expect(remaining()).toEqual({ n: 0 });

  const manifests = objects
    .values()
    .map((raw) => readArchive(raw))
    .toArray()
    .filter((record) => record.kind === "thread_manifest");
  expect(manifests).toHaveLength(1);
  const manifest = manifests[0];
  expect(manifest?.thread.id).toBe("old");
  const pages = [defined(manifest).messages];
  let { previousPart: previous } = defined(manifest);
  while (previous !== null && previous !== undefined) {
    const part = readArchive(defined(objects.get(previous)));
    expect(part.kind).toBe("thread_part");
    pages.unshift(part.messages);
    previous = part.previousPart;
  }
  const messages = pages.flat();
  expect(messages.map((m) => m.seq)).toEqual(Array.from({ length: 113 }, (_, i) => i + 1));
  for (const m of messages) {
    expect(m).toMatchObject({
      content_tex: `Ответ ${m.seq}`,
      prompt_context_json: `prompt ${m.seq}`,
    });
  }
});

test("same-time revision changes before deletion retain a short archive's source", async () => {
  const { shim, db, storage, remaining } = archiveFixture(2);
  const read = storage.getBytes.bind(storage);
  storage.getBytes = async (key) => {
    shim.sqlite
      .query("UPDATE chat_threads SET context_revision=context_revision+1 WHERE id='old'")
      .run();
    return await read(key);
  };
  expect(await runArchiveBatch(db, storage, policy)).toMatchObject({
    threadsDeleted: 0,
    threadsSkippedRace: 1,
  });
  expect(remaining()).toEqual({ n: 2 });
});

test("a full batch of races without a saved checkpoint does not enqueue an alarm", async () => {
  const { shim, db, storage } = archiveFixture(1);
  const insert = shim.sqlite.query(
    "INSERT INTO chat_threads(id,title,browser_id,created_at,updated_at) VALUES (?,'Short','b',1,1)",
  );
  for (let n = 0; n < 5; n++) {
    insert.run(`short-${n}`);
  }
  const read = storage.getBytes.bind(storage);
  storage.getBytes = async (key) => {
    shim.sqlite.query("UPDATE chat_threads SET context_revision=context_revision+1").run();
    return await read(key);
  };
  expect(await runArchiveBatch(db, storage, policy)).toMatchObject({
    threadsFound: 6,
    threadsDeleted: 0,
    threadsSkippedRace: 6,
    needsContinuation: false,
  });
});

test("concurrent jobs preserve oversized individual messages in a single complete archive", async () => {
  const { shim, db, objects, storage, remaining } = archiveFixture(3);
  const largeText = "Ж".repeat(150_000);
  shim.sqlite.query("UPDATE chat_messages SET content_tex=?").run(largeText);
  const batches = await Promise.all([
    runArchiveBatch(db, storage, policy),
    runArchiveBatch(db, storage, policy),
  ]);
  expect(batches.reduce((sum, entry) => sum + entry.threadsDeleted, 0)).toBe(1);
  expect(remaining()).toEqual({ n: 0 });
  const records = objects
    .values()
    .map((raw) => readArchive(raw))
    .toArray();
  const manifest = records.filter((record) => record.kind === "thread_manifest");
  expect(manifest).toHaveLength(1);
  expect(records.map((record) => record.messages.map((message) => message.seq))).toEqual([
    [1],
    [2],
    [3],
  ]);
  for (const record of records) {
    expect(record.messages[0]?.content_tex).toBe(largeText);
  }
});

const day = 86_400_000;
const now = 120 * day;

function addRuns(shim: SqliteD1Shim, count: number) {
  const insert =
    shim.sqlite.query(`INSERT INTO usage_runs(id,owner_key,client_request_id,payload_hash,
    thread_id,user_message_id,assistant_message_id,created_at,updated_at,expires_at,status,tier,
    quota_bucket,model,reasoning_effort,browser_id,ip_address,fingerprint)
    VALUES (?,'owner',?,'hash','old','user','assistant',1,1,1,'done','guest','low','model','low','b','','')`);
  for (let i = 0; i < count; i++) {
    insert.run(String(i), `request-${i}`);
  }
}

test("replay and archive cutoffs are strict and old attempts live as long as their thread", async () => {
  const { db, storage, shim, objects } = archiveFixture(3);
  const sql = shim.sqlite;
  addRuns(shim, 3);
  sql.run(`UPDATE usage_runs SET thread_id='missing' WHERE id='2';
    UPDATE chat_threads SET updated_at=${now - 90 * day};
    UPDATE chat_messages SET updated_at=${now - 7 * day}+seq-2,agent_items_json='private';`);
  expect(await runArchiveBatch(db, storage, policy, now - 1)).toMatchObject({
    replayCleared: 0,
    threadsDeleted: 0,
    orphanRuns: 1,
  });
  expect(await runArchiveBatch(db, storage, policy, now)).toMatchObject({
    replayCleared: 1,
    threadsDeleted: 0,
  });
  expect(sql.query("SELECT seq FROM chat_messages WHERE agent_items_json IS NULL").all()).toEqual([
    { seq: 1 },
  ]);
  expect(sql.query("SELECT context_revision, updated_at FROM chat_threads").get()).toEqual({
    context_revision: 1,
    updated_at: now - 90 * day,
  });
  expect(await runArchiveBatch(db, storage, policy, now + 1)).toMatchObject({
    replayCleared: 1,
    threadsDeleted: 0,
  });
  expect(sql.query("SELECT client_request_id FROM usage_runs WHERE id='0'").get()).toEqual({
    client_request_id: "request-0",
  });
  expect(await runArchiveBatch(db, storage, policy, now + 2)).toMatchObject({
    replayCleared: 1,
    threadsDeleted: 1,
    runsDeleted: 2,
  });
  expect(sql.query("SELECT id FROM usage_runs").all()).toEqual([{ id: "2" }]);
  for (const body of objects.values()) {
    const raw = gunzipSync(body).toString();
    expect(raw).not.toContain("agent_items_json");
    expect(raw).toContain("request-0");
    expect(raw).toContain("prompt 1");
  }
});

test("strict 90 days without replay", async () => {
  const { db, shim, storage } = archiveFixture(1);
  shim.sqlite.query("UPDATE chat_threads SET updated_at=?").run(now - 90 * day);
  for (const time of [now - 1, now, now + 1]) {
    expect((await runArchiveBatch(db, storage, policy, time)).threadsDeleted).toBe(
      Number(time > now),
    );
  }
});

test("disabled, invalid, missing, inaccessible and exhausted configurations never clean either set", async () => {
  const { db, shim, storage, objects, remaining } = archiveFixture(1);
  shim.sqlite.run("UPDATE chat_messages SET agent_items_json='private'");
  await runArchiveBatch(db, null, policy);
  await runArchiveBatch(db, storage);
  await runArchiveBatch(db, storage, defaults);
  await runArchiveBatch(db, storage, { ...policy, agentReplayAfterDays: 0 });
  await runArchiveBatch(db, storage, { ...policy, archiveAfterDays: NaN });
  await runArchiveBatch(db, storage, policy, now, () => 6);
  await runArchiveBatch(
    db,
    {
      ...storage,
      async checkAccess() {
        await Promise.resolve();
        throw new Error("offline");
      },
    },
    policy,
  );
  expect(objects.size).toBe(0);
  expect(remaining().n).toBe(1);
  expect(shim.sqlite.query("SELECT agent_items_json FROM chat_messages").get()).toEqual({
    agent_items_json: "private",
  });
});

function replayFixture(n: number) {
  const fixture = archiveFixture(n);
  fixture.shim.sqlite.run(`UPDATE chat_threads SET updated_at=${now};
    UPDATE chat_messages SET agent_items_json='private',status=CASE seq%4
      WHEN 1 THEN 'stopped' WHEN 2 THEN 'incomplete' WHEN 3 THEN 'error' ELSE 'done' END`);
  return fixture;
}

test("208 answers drain in five bounded replay batches and bump revision once each", async () => {
  const { db, shim, storage } = replayFixture(208);
  expect(shim.explainQueryPlan(replayQuery, now).join(" ")).toContain("idx_messages_replay_due");
  expect(
    shim
      .explainQueryPlan(
        "SELECT * FROM usage_runs WHERE thread_id=? AND id>? ORDER BY id LIMIT 17",
        "old",
        "0",
      )
      .join(" "),
  ).toContain("idx_runs_thread_id");
  for (let i = 1; i <= 5; i++) {
    expect(await runArchiveBatch(db, storage, policy, now, () => i)).toMatchObject({
      replayCleared: i === 5 ? 8 : 50,
      needsContinuation: i !== 5,
    });
  }
  expect((await runArchiveBatch(db, storage, policy, now)).replayCleared).toBe(0);
  expect(shim.sqlite.query("SELECT context_revision FROM chat_threads").get()).toEqual({
    context_revision: 5,
  });
  for (const n of [50, 51]) {
    const f = replayFixture(n);
    expect(
      await runArchiveBatch(f.db, f.storage, policy, now, () => (n === 50 ? 1 : 5)),
    ).toMatchObject({ replayCleared: 50, needsContinuation: false });
  }
});

test("a concurrent regeneration invalidates replay selection before the batch", async () => {
  const { db, shim, storage } = replayFixture(51);
  const batch = db.batch.bind(db);
  db.batch = async (stmts) => {
    shim.sqlite.run("UPDATE chat_messages SET run_id='new'");
    return await batch(stmts);
  };
  expect(await runArchiveBatch(db, storage, policy, now)).toMatchObject({
    replayCleared: 0,
    needsContinuation: false,
  });
  expect(shim.sqlite.query("SELECT context_revision FROM chat_threads").get()).toEqual({
    context_revision: 0,
  });
});

test("active threads skipped before replay limit and pending replay skipped before archive limit", async () => {
  const { db, shim, storage } = replayFixture(55);
  addRuns(shim, 1);
  const sql = shim.sqlite;
  sql.run(`UPDATE usage_runs SET status='running';
    UPDATE chat_threads SET updated_at=1;
    INSERT INTO chat_threads(id,title,browser_id,created_at,updated_at)
      SELECT 't'||seq,'T','b',2,2 FROM chat_messages WHERE seq<=7;
    INSERT INTO chat_messages(id,thread_id,seq,role,status,content_tex,course,doc_id,agent_items_json,created_at,updated_at)
      SELECT 'm'||seq,'t'||seq,1,'assistant','done','A','','','private',1,
      CASE WHEN seq=7 THEN 2 ELSE ${now} END FROM chat_messages WHERE seq<=7;`);
  expect(await runArchiveBatch(db, storage, policy, now)).toMatchObject({
    threadsFound: 1,
    threadsDeleted: 1,
    replayCleared: 1,
  });
  expect(sql.query("SELECT id FROM chat_threads WHERE id='t7'").get()).toBeNull();
});

test("all attempts resume across pages, fail closed on corruption and restore in order", async () => {
  const { db, storage, objects, shim, remaining } = archiveFixture(18);
  addRuns(shim, 122);
  const read = storage.getBytes.bind(storage);
  storage.getBytes = async (key) => (objects.size === 3 ? null : await read(key));
  await expect(runArchiveBatch(db, storage, policy)).rejects.toThrow("checksum");
  expect(remaining().n).toBe(18);
  expect(shim.sqlite.query("SELECT count(*) n FROM usage_runs").get()).toEqual({ n: 122 });
  storage.getBytes = read;
  expect(await runArchiveBatch(db, storage, policy)).toMatchObject({
    needsContinuation: true,
    threadsDeleted: 0,
  });
  expect(await runArchiveBatch(db, storage, policy)).toMatchObject({
    runsDeleted: 122,
    threadsDeleted: 1,
  });
  let key = objects.keys().find((k) => k.startsWith("archives/"));
  const ids: string[] = [];
  while (isNonEmpty(key)) {
    const row = readArchive(defined(objects.get(key)));
    ids.unshift(...defined(row.runs).map((r) => r.id));
    key = row.previousPart ?? undefined;
  }
  expect(ids).toEqual(
    Array.from({ length: 122 }, (_, i) => String(i)).toSorted((a, b) => a.localeCompare(b)),
  );
  expect(remaining().n).toBe(0);
  expect(shim.sqlite.query("SELECT count(*) n FROM usage_runs").get()).toEqual({ n: 0 });
});

test("even same-time run changes invalidate the whole archive", async () => {
  const { db, storage, shim, remaining } = archiveFixture(1);
  addRuns(shim, 2);
  const read = storage.getBytes.bind(storage);
  storage.getBytes = async (key) => {
    shim.sqlite.run("UPDATE usage_runs SET input_tokens=2 WHERE id='1'");
    return await read(key);
  };
  expect(await runArchiveBatch(db, storage, policy)).toMatchObject({
    threadsSkippedRace: 1,
    runsDeleted: 0,
  });
  expect(remaining().n).toBe(1);
  expect(shim.sqlite.query("SELECT count(*) n FROM usage_runs").get()).toEqual({ n: 2 });
});

test("regeneration after candidate selection never copies fresh replay to R2", async () => {
  const { db, shim, storage, objects, remaining } = archiveFixture(1);
  shim.sqlite.run(`CREATE TRIGGER start_retry AFTER INSERT ON archive_thread_progress BEGIN
    UPDATE chat_messages SET status='running',agent_items_json='never-copy';
    UPDATE chat_threads SET context_revision=context_revision+1;
    END;`);
  expect(await runArchiveBatch(db, storage, policy)).toMatchObject({ threadsSkippedRace: 1 });
  expect(remaining().n).toBe(1);
  expect(objects.size).toBe(1);
  for (const body of objects.values()) {
    const raw = gunzipSync(body).toString();
    expect(raw).not.toContain("agent_items_json");
    expect(raw).not.toContain("never-copy");
  }
});

test("a missing first part or a switched bucket prevents deletion and restarts the snapshot", async () => {
  for (const hasSwitched of [true, false]) {
    const { db, storage, objects, remaining } = archiveFixture(97);
    expect(await runArchiveBatch(db, storage, policy)).toMatchObject({ needsContinuation: true });
    expect(objects.size).toBe(6);
    if (hasSwitched) {
      objects.clear();
    } else {
      objects.delete(defined(objects.keys().next().value));
    }
    expect(await runArchiveBatch(db, storage, policy)).toMatchObject({
      chainsReset: 1,
      threadsDeleted: 0,
    });
    expect(remaining().n).toBe(97);
    expect(await runArchiveBatch(db, storage, policy)).toMatchObject({ needsContinuation: true });
    expect(await runArchiveBatch(db, storage, policy)).toMatchObject({ threadsDeleted: 1 });
  }
});

test("rechecking a long chain resumes with a bounded page budget", async () => {
  const { db, storage, remaining } = archiveFixture(257);
  for (let i = 0; i < 2; i++) {
    await runArchiveBatch(db, storage, policy);
  }
  expect(await runArchiveBatch(db, storage, policy)).toMatchObject({
    partsRechecked: 8,
    needsContinuation: true,
  });
  expect(await runArchiveBatch(db, storage, policy)).toMatchObject({
    partsRechecked: 8,
    needsContinuation: true,
  });
  expect(remaining().n).toBe(257);
  expect(await runArchiveBatch(db, storage, policy)).toMatchObject({ threadsDeleted: 1 });
});

test("DO archiver preserves thread if a new message arrives during snapshot", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const now = 1_800_000_000_000;
  const oldTs = now - 100 * 86_400_000;

  await db.batch([
    db
      .prepare(
        "INSERT INTO chat_threads (id, title, browser_id, telegram_id, created_at, updated_at) VALUES ('thr_old', 'Old', 'br1', NULL, ?, ?)",
      )
      .bind(oldTs, oldTs),
    db
      .prepare(
        "INSERT INTO chat_messages (id, thread_id, seq, role, status, content_tex, course, doc_id, created_at, updated_at) VALUES ('m1', 'thr_old', 1, 'user', 'done', 'Old Q', 'discrete', '01', ?, ?)",
      )
      .bind(oldTs, oldTs),
    db
      .prepare(
        "INSERT INTO chat_threads (id, title, browser_id, telegram_id, created_at, updated_at) VALUES ('thr_race', 'Race', 'br2', NULL, ?, ?)",
      )
      .bind(oldTs, oldTs),
    db
      .prepare(
        "INSERT INTO chat_messages (id, thread_id, seq, role, status, content_tex, course, doc_id, created_at, updated_at) VALUES ('m2', 'thr_race', 1, 'user', 'done', 'Initial Q', 'discrete', '01', ?, ?)",
      )
      .bind(oldTs, oldTs),
  ]);

  const objects = new Map<string, Uint8Array>();
  const storage: ArchiveStoragePort = {
    checkAccess: answering(() => undefined),
    async putIfAbsent(key, body) {
      await Promise.resolve();
      // Simulate a user sending a new message into thr_race right while archive is being uploaded!
      if (objects.size === 0) {
        shim.sqlite.run(
          `UPDATE chat_threads SET updated_at = ${now} WHERE id = 'thr_race';
           INSERT INTO chat_messages (id, thread_id, seq, role, status, content_tex, course, doc_id, created_at, updated_at)
           VALUES ('m2_new', 'thr_race', 2, 'user', 'done', 'Fresh Q', 'discrete', '01', ${now}, ${now});`,
        );
      }
      if (objects.has(key)) {
        return false;
      }
      objects.set(key, body);
      return true;
    },
    async getBytes(key) {
      await Promise.resolve();
      return objects.get(key) ?? null;
    },
  };

  const stats = await runArchiveBatch(
    db,
    storage,
    { ...(await loadPolicy(db)), archiveEnabled: true },
    now,
  );
  expect(stats.threadsFound).toBe(2);
  expect(stats.threadsDeleted).toBe(1);
  expect(stats.threadsSkippedRace).toBe(1);
  expect(stats.archivesWritten).toBeGreaterThanOrEqual(1);

  const remaining = await db.all<{ id: string }>(db.prepare("SELECT id FROM chat_threads"));
  expect(remaining.results.map((r) => r.id)).toEqual(["thr_race"]);
});

test("optional archive keeps history when R2 is disabled", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  shim.sqlite
    .query(
      "INSERT INTO chat_threads(id,title,browser_id,created_at,updated_at) VALUES ('old','old thread','b',1,1)",
    )
    .run();
  expect(await runArchiveBatch(db, null)).toMatchObject({ threadsDeleted: 0, runsDeleted: 0 });
  expect(shim.sqlite.query("SELECT id FROM chat_threads").get()).toEqual({ id: "old" });
});
