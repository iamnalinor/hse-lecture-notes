import { afterEach, expect, spyOn, test } from "bun:test";
import defaults from "../policy.json";
import { executeAgentRun } from "../src/chat/agent-loop";
import { autoSearchQuery } from "../src/chat/auto-search";
import { prepareTurnContext } from "../src/chat/history";
import { AgentToolRunner } from "../src/chat/tools";
import { TrackedD1 } from "../src/db";
import { admitRunAtomic } from "../src/quotas";
import type {
  ChatStreamFrame,
  CodexInputItem,
  Env,
  LlmRoundRequest,
  LlmRoundResult,
} from "../src/types";
import { SqliteD1Shim } from "./d1-shim";

const HIT = "/algebra/11_nov18_complex#thm:lec11:euler";
const searchResult = {
  output: JSON.stringify({ results: [{ ref: HIT, block_kind: "theorem", snippet: "e^{iφ}" }] }),
  step: { kind: "search" as const, q: "формула Эйлера", state: "done" as const, res: ["Теорема 11.4"] },
  fromCache: false,
};

const reasoning: CodexInputItem = { type: "reasoning", id: "rs_1", encrypted_content: "opaque" };
const answer = (text: string): LlmRoundResult => ({
  completed: true,
  status: "completed",
  text,
  truncated: false,
  // A reasoning item survives only in the stored envelope: the visible fallback has none.
  outputItems: [
    reasoning,
    { type: "message", role: "assistant", content: [{ type: "output_text", text }] },
  ],
  functionCalls: [],
  usage: { inputTokens: 10, cachedTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
});

afterEach(() => {
  // bun restores spies only on request.
  (AgentToolRunner.prototype.execute as { mockRestore?: () => void }).mockRestore?.();
});

async function run(autoSearch: boolean, question = "Что такое формула Эйлера?") {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const policy = { ...structuredClone(defaults), autoSearch };
  const env = { DB: shim.asD1(), LLM_PROVIDER: "openai" } as Env;
  const admit = await admitRunAtomic(db, policy, {
    env,
    axes: { tier: "guest", telegramId: null, browserId: "b", ipAddress: "i", fingerprint: "" },
    clientRequestId: "r",
    payloadHash: "h",
    threadId: null,
    course: "",
    docId: "",
    questionText: question,
    quote: null,
  });
  if (admit.kind !== "admitted") throw Error(admit.kind);
  const frames: ChatStreamFrame[] = [];
  const requests: LlmRoundRequest[] = [];
  await executeAgentRun({
    env,
    db,
    provider: {
      async runRound(req) {
        requests.push({ ...req, input: [...req.input] });
        return answer(`Это теорема 11.4: [формула Эйлера](${HIT}).`);
      },
    },
    policy,
    runId: admit.runId,
    userMessageId: admit.userMessageId,
    threadId: admit.threadId,
    preparedContext: admit.preparedContext,
    generatedTitle: "Existing",
    contextLimited: admit.contextLimited,
    course: "",
    docId: "",
    tier: "guest",
    bucket: admit.bucket,
    route: admit.route,
    initialReserveMicros: admit.reserveMicros,
    degraded: admit.degraded,
    questionCreatedAt: admit.questionCreatedAt,
    questionText: question,
    quote: null,
    signal: new AbortController().signal,
    isStoppedByUser: () => false,
    sendFrame: (f) => frames.push(f),
  });
  return { shim, db, admit, frames, requests };
}

const lastText = (items: readonly CodexInputItem[]) => {
  const last = items.at(-1);
  return last?.type === "message" ? (last.content[0]?.text ?? "") : "";
};

test("with the flag on, the search for the question follows it as a developer message", async () => {
  const execute = spyOn(AgentToolRunner.prototype, "execute").mockResolvedValue(searchResult);
  const r = await run(true);
  expect(execute).toHaveBeenCalledTimes(1);
  expect(JSON.parse(execute.mock.calls[0]![1])).toEqual({ query: "Что такое формула Эйлера?" });
  const input = r.requests[0]!.input;
  expect(input.at(-1)).toMatchObject({ type: "message", role: "developer" });
  expect(lastText(input)).toStartWith('<auto_search query="Что такое формула Эйлера?">\n');
  expect(lastText(input)).toContain(HIT);
  expect(input.at(-2)).toMatchObject({ type: "message", role: "user" });
  // The student sees the search like any other.
  expect(r.frames).toContainEqual({ type: "step", steps: [searchResult.step] });
});

test("the next turn replays the search byte for byte, with the stored model output", async () => {
  spyOn(AgentToolRunner.prototype, "execute").mockResolvedValue(searchResult);
  const r = await run(true);
  const stored = r.shim.sqlite
    .query("SELECT prompt_context_json AS json FROM chat_messages WHERE role='user'")
    .get() as { json: string };
  expect(JSON.parse(stored.json).retrievalItems).toHaveLength(1);

  const next = await prepareTurnContext(r.db, {
    threadId: r.admit.threadId,
    course: "",
    docId: "",
    questionText: "А доказательство?",
    quote: null,
    createdAt: Date.now(),
    generatedTitle: "Existing",
    route: {
      provider: r.admit.preparedContext.provenance.provider,
      model: r.admit.route.model,
      effort: r.admit.route.effort,
    },
    limits: defaults,
  });
  const items = next.history.items;
  const search = items.findIndex((item) => lastText([item]).startsWith("<auto_search"));
  expect(search).toBeGreaterThan(0);
  expect(items[search - 1]).toMatchObject({ type: "message", role: "user" });
  // The envelope stayed compatible: its reasoning item is replayed instead of the visible text.
  expect(items[search + 1]).toEqual(reasoning);
});

test("with the flag off, or for a one-word reply, nothing is searched up front", async () => {
  const execute = spyOn(AgentToolRunner.prototype, "execute").mockResolvedValue(searchResult);
  await run(false);
  await run(true, "спасибо");
  expect(execute).not.toHaveBeenCalled();
});

test("a search with no hits adds nothing", async () => {
  spyOn(AgentToolRunner.prototype, "execute").mockResolvedValue({
    ...searchResult,
    output: JSON.stringify({ results: [] }),
  });
  const r = await run(true);
  expect(lastText(r.requests[0]!.input)).not.toContain("auto_search");
});

test("the query is the question, with the quote in front when the question is short", () => {
  const quote = { label: "Теорема 11.4", tex: "e^{i\\varphi} =\n \\cos\\varphi + i\\sin\\varphi" };
  expect(autoSearchQuery("  а  почему так? ", quote)).toBe(
    "e^{i\\varphi} = \\cos\\varphi + i\\sin\\varphi а почему так?",
  );
  const long = "Объясни, пожалуйста, подробно, откуда берется эта формула и как ее доказать";
  expect(autoSearchQuery(long, quote)).toBe(long);
  expect(Array.from(autoSearchQuery("я".repeat(500), null))).toHaveLength(300);
});
