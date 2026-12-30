import { DurableObject } from "cloudflare:workers";

import type { ChatStreamFrame, Env } from "../types";

import { type ArchiveBatchStats, r2ToArchiveStorage, runArchiveBatch } from "../archive/archiver";
import { TrackedD1 } from "../db";
import { classifyError } from "../http/public-error";
import { createLlmProvider } from "../llm/provider";
import { loadPolicy } from "../quotas/policy";
import { purgeExpiredTelegramLoginRows } from "../telegram/code-repo";
import { executeAgentRun } from "./agent-loop";
import { type AcceptedMessage, metaFrame } from "./send-route";

const encoder = new TextEncoder();

/** Name of the object that runs the daily archive; every other object runs one chat message. */
export const DAILY_ARCHIVER = "daily-archiver";

/** Storage key of a stop that came before the run was handed to its object. */
const STOP_REQUESTED = "stopRequested";

export class ChatRunner extends DurableObject<Env> {
  private active: AbortController | null = null;
  private pendingRun: (() => Promise<void>) | null = null;
  private stopRequested = false;

  private async runMessage(
    { admit, policy, tier }: AcceptedMessage,
    abort: AbortController,
    sendFrame: (frame: ChatStreamFrame) => void,
  ): Promise<void> {
    const db = new TrackedD1(this.env.DB);
    try {
      const provider = createLlmProvider(this.env, admit.route.connection);
      await executeAgentRun({
        env: this.env,
        db,
        provider,
        policy,
        tier,
        ...admit.question,
        generatedTitle: admit.generatedTitle,
        preparedContext: admit.preparedContext,
        contextLimited: admit.contextLimited,
        questionCreatedAt: admit.questionCreatedAt,
        generationDeadlineMs: admit.generationDeadlineMs,
        runId: admit.runId,
        userMessageId: admit.userMessageId,
        threadId: admit.threadId,
        bucket: admit.bucket,
        route: admit.route,
        initialReserveMicros: admit.reserveMicros,
        degraded: admit.degraded,
        signal: abort.signal,
        isStoppedByUser: () => abort.signal.aborted,
        sendFrame,
      });
    } catch (error) {
      const failure = classifyError(error);
      sendFrame({ type: "error", code: failure.code, message: failure.message });
    } finally {
      // Workers logs are the only sink, and this line is read there.
      // eslint-disable-next-line no-console -- see above
      console.log(
        JSON.stringify({
          event: "chat_run_telemetry",
          runId: admit.runId,
          ...db.telemetry.snapshot(),
        }),
      );
    }
  }

  /** Each cron or alarm invocation processes one bounded archive batch. */
  async runDailyArchive(): Promise<ArchiveBatchStats> {
    const db = new TrackedD1(this.env.DB);
    await purgeExpiredTelegramLoginRows(db, Date.now());
    const storage =
      this.env.ARCHIVE_BUCKET === undefined ? null : r2ToArchiveStorage(this.env.ARCHIVE_BUCKET);
    if (storage === null) {
      return await runArchiveBatch(db, null);
    }
    let policy;
    try {
      policy = await loadPolicy(db);
    } catch {
      return await runArchiveBatch(db, storage);
    }
    const now = Date.now();
    const stats = await runArchiveBatch(db, storage, policy, now, () => {
      // Synchronous reservation in the archive DO survives retries and restarts.
      const day = Math.floor(now / 86_400_000);
      const sql = this.ctx.storage.sql;
      sql.exec(
        "CREATE TABLE IF NOT EXISTS archive_budget(id INTEGER PRIMARY KEY,day INTEGER,batches INTEGER)",
      );
      return sql
        .exec<{ batches: number }>(
          `INSERT INTO archive_budget VALUES(1,?,1)
        ON CONFLICT(id) DO UPDATE SET day=excluded.day,
          batches=CASE WHEN day=excluded.day THEN batches+1 ELSE 1 END RETURNING batches`,
          day,
        )
        .one().batches;
    });
    if (stats.needsContinuation) {
      await this.ctx.storage.setAlarm(Date.now() + 1000);
    }
    return stats;
  }

  async alarm(): Promise<void> {
    if (this.ctx.id.equals(this.env.CHAT_RUNNER.idFromName(DAILY_ARCHIVER))) {
      await this.runDailyArchive();
      return;
    }

    // An alarm has its own Cloudflare invocation, independent of the visitor's HTTP request.
    // Clear the callback before running it so an alarm retry cannot resend a model request.
    // If the object restarts, D1's run timeout handles the lost callback and stream.
    const run = this.pendingRun;
    this.pendingRun = null;
    await run?.();
  }

  async startMessage({
    admit,
    policy,
    tier,
  }: AcceptedMessage): Promise<ReadableStream<Uint8Array>> {
    const abort = new AbortController();
    this.active = abort;
    // A replay can expose the run ID while the original request is handing it off.
    // The object may have been replaced since the stop, so its storage is asked too.
    if (this.stopRequested || (await this.ctx.storage.get(STOP_REQUESTED)) === true) {
      abort.abort("user_stop");
    }
    let sink: null | ReadableByteStreamController = null;
    const stream = new ReadableStream(
      {
        type: "bytes",
        start(controller) {
          sink = controller;
        },
        cancel() {
          sink = null;
        },
      },
      { highWaterMark: 1024 * 1024 },
    );
    const sendFrame = (frame: ChatStreamFrame) => {
      if (sink === null) {
        return;
      }
      if ((sink.desiredSize ?? 0) <= 0) {
        sink.error(new Error("Chat stream reader fell behind"));
        sink = null;
        return;
      }
      sink.enqueue(encoder.encode(`${JSON.stringify(frame)}\n`));
    };
    sendFrame(metaFrame(admit, tier));
    this.pendingRun = async () => {
      try {
        await this.runMessage({ admit, policy, tier }, abort, sendFrame);
      } finally {
        this.active = null;
        sink?.close();
        await this.ctx.storage.delete(STOP_REQUESTED);
      }
    };
    try {
      await this.ctx.storage.setAlarm(Date.now());
    } catch (error) {
      this.pendingRun = null;
      this.active = null;
      await stream.cancel();
      throw error;
    }
    return stream;
  }

  /** Resolves once the stop would survive a restart of the object. */
  async stopMessage(): Promise<void> {
    this.stopRequested = true;
    this.active?.abort("user_stop");
    await this.ctx.storage.put(STOP_REQUESTED, true);
  }
}
