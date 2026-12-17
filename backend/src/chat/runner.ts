import { DurableObject } from "cloudflare:workers";
import { r2ToArchiveStorage, runArchiveBatch, type ArchiveBatchStats } from "../archiver";
import { TrackedD1 } from "../db";
import { createLlmProvider } from "../llm/provider";
import { classifyError } from "../public-error";
import { loadPolicy } from "../quotas";
import { abandonUnstartedRun } from "../quotas/finalize";
import type { Env, ChatStreamFrame } from "../types";
import { executeAgentRun } from "./agent-loop";
import { metaFrame, type AcceptedMessage } from "./send-route";

const encoder = new TextEncoder();

/** Name of the object that runs the daily archive; every other object runs one chat message. */
export const DAILY_ARCHIVER = "daily-archiver";

/** Storage key of the admitted run whose model call has not started yet. */
export const PENDING_RUN_KEY = "pending_run";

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
      const provider = createLlmProvider(this.env, db, admit.route.connection);
      await executeAgentRun({
        env: this.env,
        db,
        provider,
        policy,
        tier,
        ...admit.question,
        requestTitle: admit.requestTitle,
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
    const storage = this.env.ARCHIVE_BUCKET ? r2ToArchiveStorage(this.env.ARCHIVE_BUCKET) : null;
    if (!storage) return runArchiveBatch(db, null);
    let policy;
    try {
      policy = await loadPolicy(db);
    } catch {
      return runArchiveBatch(db, storage);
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
    if (stats.needsContinuation) await this.ctx.storage.setAlarm(Date.now() + 1_000);
    return stats;
  }

  async alarm(): Promise<void> {
    if (this.ctx.id.equals(this.env.CHAT_RUNNER.idFromName(DAILY_ARCHIVER))) {
      await this.runDailyArchive();
      return;
    }

    // An alarm has its own Cloudflare invocation, independent of the visitor's HTTP request.
    // The stored run ID outlives a restart, the callback in memory does not. Both are cleared
    // before the model call, so an alarm retry cannot resend it; a restart after this point
    // leaves the run to D1's expiry sweep, which charges the uncertain cost of a started call.
    const pendingRunId = await this.ctx.storage.get<string>(PENDING_RUN_KEY);
    if (pendingRunId !== undefined) await this.ctx.storage.delete(PENDING_RUN_KEY);
    const run = this.pendingRun;
    this.pendingRun = null;
    if (run) {
      await run();
    } else if (pendingRunId !== undefined) {
      // The object restarted between admission and the alarm: the model was never called.
      await abandonUnstartedRun(new TrackedD1(this.env.DB), pendingRunId);
    }
  }

  async startMessage({
    admit,
    policy,
    tier,
  }: AcceptedMessage): Promise<ReadableStream<Uint8Array>> {
    const abort = new AbortController();
    this.active = abort;
    // A replay can expose the run ID while the original request is handing it off.
    if (this.stopRequested) abort.abort("user_stop");
    let sink: ReadableByteStreamController | null = null;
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
      if (!sink) return;
      if ((sink.desiredSize ?? 0) <= 0) {
        sink.error(new Error("Chat stream reader fell behind"));
        sink = null;
        return;
      }
      sink.enqueue(encoder.encode(JSON.stringify(frame) + "\n"));
    };
    sendFrame(metaFrame(admit, tier));
    this.pendingRun = async () => {
      try {
        await this.runMessage({ admit, policy, tier }, abort, sendFrame);
      } finally {
        this.active = null;
        sink?.close();
      }
    };
    try {
      await this.ctx.storage.put(PENDING_RUN_KEY, admit.runId);
      await this.ctx.storage.setAlarm(Date.now());
    } catch (error) {
      this.pendingRun = null;
      this.active = null;
      await stream.cancel();
      throw error;
    }
    return stream;
  }

  async stopMessage(): Promise<void> {
    this.stopRequested = true;
    this.active?.abort("user_stop");
  }
}
