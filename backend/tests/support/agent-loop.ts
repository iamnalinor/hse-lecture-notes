import type {
  ChatStreamFrame,
  Env,
  LlmProvider,
  LlmRoundRequest,
  LlmRoundResult,
  ServicePolicy,
} from "../../src/types";

import defaults from "../../policy.json";
import { executeAgentRun } from "../../src/chat/agent-loop";
import { TrackedD1 } from "../../src/db";
import { admitRunAtomic } from "../../src/quotas/admit";
import { isNonEmpty } from "../../src/text";
import { SqliteD1Shim } from "./d1";

/** Asks one question through the real admission, loop and finalization on an SQLite database. */
export async function fixture(
  rounds: LlmRoundResult[],
  maxRounds = 6,
  hasTitle = false,
  maxOutputChars = defaults.maxToolOutputChars,
  maxRunDurationMs = defaults.maxRunDurationMs,
  options: {
    stop?: AbortController;
    routes?: NonNullable<ServicePolicy["routes"]>;
    question?: string;
    generationDeadlineMs?: number;
    provider?: LlmProvider;
    env?: Partial<Env>;
    /** Asks the question in the thread of an earlier fixture. */
    after?: { shim: SqliteD1Shim; threadId: string };
  } = {},
) {
  const shim = options.after?.shim ?? new SqliteD1Shim(),
    db = new TrackedD1(shim.asD1()),
    policy = {
      ...structuredClone(defaults),
      maxToolRounds: maxRounds,
      maxRunDurationMs,
      maxToolOutputChars: maxOutputChars,
      maxTotalToolOutputChars: maxOutputChars,
      routes: options.routes,
    };
  const env = { DB: shim.asD1(), LLM_PROVIDER: "openai", ...options.env } as Env;
  let threadId = options.after?.threadId ?? null;
  if (hasTitle && threadId === null) {
    // Before the admission, which tells the model whether the thread needs a title.
    threadId = "thr_titled";
    shim.sqlite.run(
      `INSERT INTO chat_threads (id, title, generated_title, browser_id, created_at, updated_at)
       VALUES (?, '', 'Existing', 'b', 1, 1)`,
      [threadId],
    );
  }
  const admit = await admitRunAtomic(db, policy, {
    env,
    axes: { tier: "guest", telegramId: null, browserId: "b", ipAddress: "i", fingerprint: "" },
    clientRequestId: crypto.randomUUID(),
    payloadHash: "h",
    threadId,
    course: "",
    docId: "",
    questionText: options.question ?? "Вопрос",
    quote: null,
  });
  if (admit.kind !== "admitted") {
    throw new Error(admit.kind);
  }
  const frames: ChatStreamFrame[] = [],
    requests: LlmRoundRequest[] = [];
  await executeAgentRun({
    env,
    db,
    provider: options.provider ?? {
      async runRound(req) {
        await Promise.resolve();
        requests.push(req);
        const r = rounds.shift();
        if (r === undefined) {
          throw new Error("unexpected extra request");
        }
        if (isNonEmpty(r.text)) {
          req.onDelta(r.text);
        }
        return r;
      },
    },
    policy,
    generationDeadlineMs: options.generationDeadlineMs ?? admit.generationDeadlineMs,
    runId: admit.runId,
    threadId: admit.threadId,
    preparedContext: admit.preparedContext,
    generatedTitle: admit.generatedTitle,
    contextLimited: admit.contextLimited,
    course: "",
    docId: "",
    tier: "guest",
    bucket: admit.bucket,
    route: admit.route,
    initialReserveMicros: admit.reserveMicros,
    degraded: admit.degraded,
    questionCreatedAt: admit.questionCreatedAt,
    questionText: options.question ?? "Вопрос",
    quote: null,
    signal: options.stop?.signal ?? new AbortController().signal,
    isStoppedByUser: () => Boolean(options.stop?.signal.aborted),
    sendFrame: (f) => {
      frames.push(f);
    },
  });
  const message = shim.sqlite
    .query(
      "SELECT status,content_tex,suggestion FROM chat_messages WHERE role='assistant' ORDER BY seq DESC",
    )
    .get();
  return { shim, threadId: admit.threadId, frames, requests, message };
}
