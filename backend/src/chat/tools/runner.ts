import type { ChatStep } from "../../types";
import type { ToolArgs, ToolExecutionContext, ToolResult } from "./types";

import { isNonEmpty } from "../../text";
import { findToolHandler } from "./registry";
import { runSampleProblems, SAMPLE_PROBLEMS_TOOL } from "./sample-problems";

/** With less than this left for the turn no tool can say anything useful: the budget counts as spent. */
const MIN_OUTPUT_CHARS = 200;
/** In place of a result that does not fit: a cut one would not be valid JSON. */
const OVERSIZED_OUTPUT_ERROR = JSON.stringify({
  truncated: true,
  error: "The result does not fit the output limit",
});
/** The same for a limit too small to hold the explanation. */
const OVERSIZED_OUTPUT_NOTE = JSON.stringify({ truncated: true });

/** Arguments arrive as a JSON string; they must be an object. Null when they are not. */
function parseToolArgs(rawArgs: string): null | ToolArgs {
  try {
    const parsed: unknown = isNonEmpty(rawArgs) ? JSON.parse(rawArgs) : {};
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("not an object");
    }
    return parsed as ToolArgs;
  } catch {
    return null;
  }
}

/**
Runs the model's tool calls for one turn: parses arguments, caches repeated calls and
limits material returned per call and per turn. The loop may add a fixed explanation for skipped calls.
*/
export class AgentToolRunner {
  private readonly ctx: ToolExecutionContext;
  private readonly cache = new Map<string, { output: string; step: ChatStep }>();
  private totalOutputChars = 0;

  constructor(ctx: ToolExecutionContext) {
    this.ctx = ctx;
  }

  private run(name: string, args: ToolArgs, limit: number): Promise<ToolResult> | ToolResult {
    // The registry adapter for the bank only forwards the model arguments.
    if (name === SAMPLE_PROBLEMS_TOOL.name) {
      return runSampleProblems(args, fetch, limit);
    }
    const handler = findToolHandler(name);
    // Tools that size their output see the budget this call really has, not the per-call maximum.
    if (handler !== undefined) {
      return handler({ ...this.ctx, maxToolOutputChars: limit }, args);
    }
    return {
      output: JSON.stringify({ error: `Unknown tool: ${name}` }),
      step: { kind: "note", note: `Неизвестный инструмент ${name}`, state: "error" },
    };
  }

  private get outputCharsLeft(): number {
    return this.ctx.maxTotalToolOutputChars - this.totalOutputChars;
  }

  private capped(output: string, limit: number): string {
    const text =
      output.length <= limit
        ? output
        : ([OVERSIZED_OUTPUT_ERROR, OVERSIZED_OUTPUT_NOTE].find((note) => note.length <= limit) ??
          "");
    this.totalOutputChars += text.length;
    return text;
  }

  get isOutputBudgetExhausted(): boolean {
    // Skip calls that cannot even return a truncation notice.
    return (
      Math.min(this.ctx.maxToolOutputChars, this.outputCharsLeft) < OVERSIZED_OUTPUT_NOTE.length ||
      this.outputCharsLeft < Math.min(MIN_OUTPUT_CHARS, this.ctx.maxToolOutputChars)
    );
  }

  async execute(
    name: string,
    rawArgs: string,
  ): Promise<{ output: string; step: ChatStep; fromCache: boolean }> {
    if (this.isOutputBudgetExhausted) {
      return {
        output: "",
        step: { kind: "note", state: "error", note: "Лимит инструментов" },
        fromCache: false,
      };
    }
    const limit = Math.min(this.ctx.maxToolOutputChars, this.outputCharsLeft);
    const args = parseToolArgs(rawArgs);
    if (args === null) {
      return {
        output: this.capped(JSON.stringify({ error: "Invalid JSON arguments" }), limit),
        step: { kind: "note", note: `Ошибка аргументов ${name}`, state: "error" },
        fromCache: false,
      };
    }

    const cacheKey = `${name}:${JSON.stringify(args)}`;
    const cached = this.cache.get(cacheKey);
    // Tools size their results to the budget: one made for a larger budget has to be made again.
    if (cached !== undefined && cached.output.length <= limit) {
      return { output: this.capped(cached.output, limit), step: cached.step, fromCache: true };
    }

    const result = await this.run(name, args, limit);

    if (result.output.length > limit) {
      return {
        output: this.capped(result.output, limit),
        step: { kind: "note", state: "error", note: "Лимит инструментов" },
        fromCache: false,
      };
    }
    this.cache.set(cacheKey, result);
    return { ...result, output: this.capped(result.output, limit), fromCache: false };
  }
}
