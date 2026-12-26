import { llmProviderIdentity } from "../llm/provider";
import { recordTurnFailure } from "./agent/failure";
import { playRound } from "./agent/round";
import { applyInterruption, settleRun } from "./agent/settle";
import { type AgentLoopParams, createTurnState, type RoundContext } from "./agent/state";
import { turnTools } from "./agent/tool-calls";
import { insertAutoSearch, logAutoSearchOutcome } from "./auto-search";
import { type PreparedTurnContext, prepareTurnContext } from "./history";
import { metadataPrompt, SYSTEM_PROMPT } from "./system-prompt";
import { AgentToolRunner } from "./tools/runner";

/**
Runs one chat turn: model rounds with tool calls until an answer, then settles the run once.
Invariant: the last model response of a turn is the answer. `suggest_reply` counts in any round,
the last valid call wins, and it is dropped when the turn does not end done (see `agent/tool-calls.ts`).
*/
export async function executeAgentRun(p: AgentLoopParams): Promise<void> {
  const s = createTurnState(p);

  // The generation deadline includes any delay between admission and the alarm.
  const abort = new AbortController();
  const remainingMs = p.generationDeadlineMs - Date.now();
  const expire = () => {
    abort.abort("run_timeout");
  };
  // An expired deadline aborts synchronously, before the first model call.
  if (remainingMs <= 0) {
    expire();
  }
  const timer = remainingMs > 0 ? setTimeout(expire, remainingMs) : undefined;
  const forwardAbort = () => {
    abort.abort(p.signal.reason);
  };
  if (p.signal.aborted) {
    forwardAbort();
  } else {
    p.signal.addEventListener("abort", forwardAbort, { once: true });
  }

  let prepared: PreparedTurnContext | undefined = p.preparedContext;
  let autoRefs: string[] = [];
  try {
    prepared ??= await prepareTurnContext(p.db, {
      threadId: p.threadId,
      course: p.course,
      docId: p.docId,
      questionText: p.questionText,
      quote: p.quote,
      createdAt: p.questionCreatedAt,
      generatedTitle: p.generatedTitle ?? null,
      route: {
        provider: await llmProviderIdentity(p.env, p.route.connection),
        model: p.route.model,
        effort: p.route.effort,
      },
      limits: p.policy,
    });
    s.input = [...prepared.history.items];
    const round: RoundContext = {
      p,
      s,
      signal: abort.signal,
      prepared,
      instructions: `${SYSTEM_PROMPT}\n\n${metadataPrompt(p.provider.serviceCallOrder)}`,
      tools: turnTools(p.provider.serviceCallOrder),
      runner: new AgentToolRunner({
        signal: abort.signal,
        env: p.env,
        db: p.db,
        currentCourse: p.course,
        currentDocId: p.docId,
        currentDocOrder: prepared.snapshot.currentDocOrder,
        maxToolOutputChars: p.policy.maxToolOutputChars,
        maxTotalToolOutputChars: p.policy.maxTotalToolOutputChars,
      }),
    };
    if (!abort.signal.aborted) {
      autoRefs = await insertAutoSearch(p, s, prepared, round.runner);
    }
    for (let n = 1; n <= p.policy.maxToolRounds && !abort.signal.aborted && s.canContinue; n++) {
      if ((await playRound(round, n)) === "stop") {
        break;
      }
    }
  } catch (error) {
    recordTurnFailure(p, s, error, abort.signal);
  } finally {
    clearTimeout(timer);
    p.signal.removeEventListener("abort", forwardAbort);
  }

  logAutoSearchOutcome(p, s, autoRefs);
  applyInterruption(p, s, {
    timedOut: abort.signal.reason === "run_timeout",
    runAborted: abort.signal.aborted,
  });
  await settleRun(p, s, prepared);
}
