import { expect, mock, test } from "bun:test";
import { TrackedD1 } from "../src/db";
import { admitRunAtomic } from "../src/quotas";
import defaults from "../policy.json";
import { SqliteD1Shim } from "./d1-shim";
import type { AcceptedMessage } from "../src/chat/send-route";
import type { Env } from "../src/types";

void mock.module("cloudflare:workers", () => ({
  DurableObject: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));
const { ChatRunner, DAILY_ARCHIVER, PENDING_RUN_KEY } = await import("../src/chat/runner");

/** The part of `DurableObjectState` the runner uses; storage survives a "restart" (a new runner). */
function objectState(name: string) {
  const values = new Map<string, unknown>();
  const alarms: number[] = [];
  const storage = {
    get: async (key: string) => values.get(key),
    put: async (key: string, value: unknown) => void values.set(key, value),
    delete: async (key: string) => values.delete(key),
    setAlarm: async (at: number) => void alarms.push(at),
  };
  return {
    values,
    alarms,
    state: { id: { name, equals: (o: { name: string }) => o.name === name }, storage },
  };
}

async function admitted() {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const policy = structuredClone(defaults);
  const env = {
    DB: shim.asD1(),
    LLM_PROVIDER: "openai",
    CHAT_RUNNER: { idFromName: (name: string) => ({ name }) },
  } as unknown as Env;
  const admit = await admitRunAtomic(db, policy, {
    env,
    axes: { tier: "guest", telegramId: null, browserId: "b", ipAddress: "i", fingerprint: "" },
    clientRequestId: "r",
    payloadHash: "h",
    threadId: null,
    course: "",
    docId: "",
    questionText: "Вопрос",
    quote: null,
  });
  if (admit.kind !== "admitted") throw Error(admit.kind);
  const message = { admit, policy, tier: "guest" } as AcceptedMessage;
  return { shim, env, message };
}

type Runner = InstanceType<typeof ChatRunner>;
type RunMessage = (
  m: AcceptedMessage,
  abort: AbortController,
  send: (f: object) => void,
) => Promise<void>;

/** Replaces the model run: records each start and the abort state it saw. */
function stubRun(runner: Runner) {
  const starts: boolean[] = [];
  (runner as unknown as { runMessage: RunMessage }).runMessage = async (_m, abort, send) => {
    starts.push(abort.signal.aborted);
    send({ type: "delta", text: "ответ" });
  };
  return starts;
}

const runner = (state: unknown, env: Env) => new ChatRunner(state as never, env);

async function readAll(stream: ReadableStream<Uint8Array>) {
  const text = await new Response(stream).text();
  return text
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { type: string });
}

test("the model is called from the alarm, once, on the stream returned to the visitor", async () => {
  const { env, message } = await admitted();
  const { values, alarms, state } = objectState("run");
  const chat = runner(state, env);
  const starts = stubRun(chat);

  const stream = await chat.startMessage(message);
  expect(starts).toEqual([]);
  expect(alarms).toHaveLength(1);
  expect(values.get(PENDING_RUN_KEY)).toBe(message.admit.runId);

  await chat.alarm();
  await chat.alarm(); // a retry must not resend the model request
  expect(starts).toEqual([false]);
  expect(values.has(PENDING_RUN_KEY)).toBe(false);
  expect((await readAll(stream)).map((f) => f.type)).toEqual(["meta", "delta"]);
});

test("a stop before the alarm reaches the run as an aborted signal", async () => {
  const { env, message } = await admitted();
  const { state } = objectState("run");
  const chat = runner(state, env);
  const starts = stubRun(chat);

  const stream = await chat.startMessage(message);
  await chat.stopMessage();
  await chat.alarm();
  expect(starts).toEqual([true]);
  await stream.cancel();
});

test("a run lost to a restart before the alarm is closed without a charge", async () => {
  const { shim, env, message } = await admitted();
  const { values, state } = objectState("run");
  const before = runner(state, env);
  stubRun(before);
  await before.startMessage(message);

  const after = runner(state, env); // same storage, empty memory
  const starts = stubRun(after);
  await after.alarm();

  expect(starts).toEqual([]);
  expect(values.has(PENDING_RUN_KEY)).toBe(false);
  expect(
    shim.sqlite.query("SELECT status, error_code, actual_cost_micros FROM usage_runs").get(),
  ).toEqual({ status: "error", error_code: "run_not_started", actual_cost_micros: 0 });
  expect(shim.sqlite.query("SELECT global_reserved_micros FROM budget_reserves").get()).toEqual({
    global_reserved_micros: 0,
  });
});

test("the archiver's alarm runs the archive, not a chat run", async () => {
  const { env } = await admitted();
  const { state } = objectState(DAILY_ARCHIVER);
  const archiver = runner(state, env);
  const starts = stubRun(archiver);
  let archived = 0;
  archiver.runDailyArchive = async () => {
    archived += 1;
    return {} as Awaited<ReturnType<Runner["runDailyArchive"]>>;
  };

  await archiver.alarm();
  expect(archived).toBe(1);
  expect(starts).toEqual([]);
});
