import { expect, mock, test } from "bun:test";

import type { AcceptedMessage } from "../../src/chat/send-route";
import type { Env } from "../../src/types";

import defaults from "../../policy.json";
import { TrackedD1 } from "../../src/db";
import { admitRunAtomic } from "../../src/quotas/admit";
import { answering } from "../support/async";
import { SqliteD1Shim } from "../support/d1";

void mock.module("cloudflare:workers", () => ({
  DurableObject: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));
// eslint-disable-next-line @typescript-eslint/naming-convention -- a class from a dynamic import
const { ChatRunner, DAILY_ARCHIVER } = await import("../../src/chat/runner");

/** The part of `DurableObjectState` the runner uses. */
function objectState(name: string) {
  const alarms: number[] = [];
  const stored = new Map<string, unknown>();
  const storage = {
    get: answering((key: string) => stored.get(key)),
    put: answering((key: string, value: unknown) => {
      stored.set(key, value);
    }),
    delete: answering((key: string) => stored.delete(key)),
    setAlarm: answering((at: number) => {
      alarms.push(at);
    }),
  };
  return {
    alarms,
    stored,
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
  if (admit.kind !== "admitted") {
    throw new Error(admit.kind);
  }
  const message = { admit, policy, tier: "guest" } as AcceptedMessage;
  return { env, message };
}

type Runner = InstanceType<typeof ChatRunner>;
/** Replaces the model run: records each start and the abort state it saw. */
function stubRun(runner: Runner) {
  type RunMessage = (
    m: AcceptedMessage,
    abort: AbortController,
    send: (f: object) => void,
  ) => Promise<void>;
  const starts: boolean[] = [];
  const runMessage: RunMessage = answering((_m, abort, send) => {
    starts.push(abort.signal.aborted);
    send({ type: "delta", text: "ответ" });
  });
  Object.assign(runner, { runMessage });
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
  const { alarms, state } = objectState("run");
  const chat = runner(state, env);
  const starts = stubRun(chat);

  const stream = await chat.startMessage(message);
  expect(starts).toEqual([]);
  expect(alarms).toHaveLength(1);

  await chat.alarm();
  await chat.alarm(); // a retry must not resend the model request
  expect(starts).toEqual([false]);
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

test("a stop that came before the hand-off survives a restart of the object", async () => {
  const { env, message } = await admitted();
  const { state, stored } = objectState("run");
  await runner(state, env).stopMessage();
  const restarted = runner(state, env);
  const starts = stubRun(restarted);

  const stream = await restarted.startMessage(message);
  await restarted.alarm();
  expect(starts).toEqual([true]);
  expect(stored.size).toBe(0);
  await stream.cancel();
});

test("the archiver's alarm runs the archive, not a chat run", async () => {
  const { env } = await admitted();
  const { state } = objectState(DAILY_ARCHIVER);
  const archiver = runner(state, env);
  const starts = stubRun(archiver);
  let archived = 0;
  archiver.runDailyArchive = async () => {
    await Promise.resolve();
    archived += 1;
    return {} as Awaited<ReturnType<Runner["runDailyArchive"]>>;
  };

  await archiver.alarm();
  expect(archived).toBe(1);
  expect(starts).toEqual([]);
});
